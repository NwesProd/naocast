import { prisma } from "@/lib/db";
import { Prisma } from "@/app/generated/prisma/client";
import { getLocalWorkingPath } from "@/lib/storage";
import { workDirFor } from "@/lib/pipeline/render";
import { extractSpeechAudio } from "@/lib/pipeline/ffmpeg";
import { mkdtemp, rm } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { transcribeAudio } from "@/lib/pipeline/transcribe";
import { diarizeAudio, assignSpeakers } from "@/lib/pipeline/diarize";
import { FINAL_SOURCE_ID } from "@/lib/transcriptSource";

// Étape "Cut" du tunnel de montage (ou "Régénérer" en relecture) : génère le
// transcript de l'épisode à partir d'UN SEUL rush choisi explicitement par
// l'utilisateur, avec reconnaissance des locuteurs (pyannote.ai). Exécuté par
// le worker (job MANUAL_TRANSCRIBE, cf. worker/pipeline.ts) plutôt que dans
// le cycle requête/réponse HTTP : la diarization est un job asynchrone côté
// pyannote.ai (polling, jusqu'à plusieurs minutes sur un épisode long), bien
// trop long pour une requête web sans provoquer de timeout côté proxy
// (502 constaté en conditions réelles sur Railway).
// onProgress (0 à 1) : téléchargement 0-5 %, transcription 5-65 %, reconnaissance des locuteurs 65-97 %, puis enregistrement.
export async function runManualTranscribe(
  episodeId: string,
  rushId: string,
  expectedSpeakerCount: number | null,
  onProgress?: (fraction: number) => void,
): Promise<void> {
  onProgress?.(0.01);
  let sourceKey: string | null;
  if (rushId === FINAL_SOURCE_ID) {
    // Épisode final déposé : l'audio est plus léger à télécharger que la vidéo.
    const finals = await prisma.exportAsset.findMany({
      where: { episodeId, type: { in: ["VIDEO", "AUDIO"] } },
      orderBy: { createdAt: "desc" },
    });
    sourceKey =
      (finals.find((f) => f.type === "AUDIO") ?? finals[0])?.storageKey ?? null;
    if (!sourceKey) throw new Error("Aucun épisode final déposé.");
  } else {
    const rush = await prisma.rushSource.findFirst({
      where: { id: rushId, episodeId, status: "READY" },
    });
    sourceKey = rush?.storageKey ?? null;
    if (!sourceKey) throw new Error("Rush introuvable ou pas encore prêt.");
  }

  const localPath = await getLocalWorkingPath(sourceKey, workDirFor(episodeId));

  onProgress?.(0.05);
  // L'audio parole est extrait UNE fois (l'extraction depuis une grosse vidéo est la partie lente), puis partagé par la
  // transcription et la reconnaissance des locuteurs.
  const audioDir = await mkdtemp(path.join(tmpdir(), "podtool-speech-"));
  try {
    const speechPath = path.join(audioDir, "speech.mp3");
    await extractSpeechAudio(localPath, speechPath);
    onProgress?.(0.12);
    const segments = await transcribeAudio(
      speechPath,
      (f) => onProgress?.(0.12 + 0.53 * f),
      true,
    );
    onProgress?.(0.65);

    // Reconnaissance des locuteurs : best-effort, son échec ne doit pas priver
    // l'utilisateur du transcript lui-même (cf. lib/pipeline/diarize.ts).
    let withSpeakers: ((typeof segments)[number] & {
      speaker: string | null;
    })[] = segments.map((s) => ({
      ...s,
      speaker: null,
    }));
    const speakerLabels: string[] = [];
    try {
      const diarization = await diarizeAudio(
        speechPath,
        expectedSpeakerCount,
        (f) => onProgress?.(0.65 + 0.32 * f),
        true,
      );
      withSpeakers = assignSpeakers(segments, diarization);
      speakerLabels.push(...new Set(diarization.map((d) => d.speaker)));
    } catch (err) {
      console.warn(
        `[transcript] reconnaissance des locuteurs indisponible pour l'épisode ${episodeId}:`,
        (err as Error).message,
      );
    }

    onProgress?.(0.98);
    await prisma.$transaction([
      prisma.transcriptSegment.deleteMany({ where: { episodeId } }),
      prisma.episodeSpeaker.deleteMany({ where: { episodeId } }),
      prisma.transcriptSegment.createMany({
        data: withSpeakers.map((s) => ({
          episodeId,
          startMs: s.startMs,
          endMs: s.endMs,
          text: s.text,
          speaker: s.speaker,
          words: s.words as unknown as Prisma.InputJsonValue,
        })),
      }),
      ...(speakerLabels.length > 0
        ? [
            prisma.episodeSpeaker.createMany({
              data: speakerLabels.map((label) => ({ episodeId, label })),
            }),
          ]
        : []),
    ]);
  } finally {
    await rm(audioDir, { recursive: true, force: true });
  }
}

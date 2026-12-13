import { createHash } from 'node:crypto';
import type { NimiElectronAppBusinessServices } from '@nimiplatform/kit/shell/electron/main';
import type { NimiLocalAppScenarioJobSpec, NimiLocalAppTextTurnInput } from '@nimiplatform/sdk/app';
import { createNimiLocalAppRuntimeScenarioJobClient } from '@nimiplatform/sdk/app';
import { observeRuntimeSpeechSynthesize, observeRuntimeSpeechTranscribe } from '@nimiplatform/kit/features/generation/runtime';

function continuityPayload(value: unknown): number[] {
  if (typeof value !== 'string' || !value) throw new Error('Invalid notebook continuity payload');
  const bytes = Buffer.from(value, 'base64');
  if (bytes.toString('base64') !== value) throw new Error('Invalid notebook continuity encoding');
  return Array.from(bytes);
}

const taskCapabilities = { main: 'text.generate', speech: 'audio.synthesize', transcribe: 'audio.transcribe' };

// The worker carries only this task's version. The host retains ownership of
// slot selection and sends the actual expectation to Runtime on every call.
async function taskSelection(services: NimiElectronAppBusinessServices, slotId: keyof typeof taskCapabilities, signal: AbortSignal) {
  const snapshot = await services.aiConfig.get({ slotId });
  signal.throwIfAborted();
  const choice = snapshot.effectiveSelections.find(item => item.capabilityContract === taskCapabilities[slotId]);
  if (choice?.state !== 'ready' || !snapshot.revision) throw new Error('Choose an available model in Nimi Center.');
  const selection = {
    slotId, expectedRevision: snapshot.revision,
    ...(choice.resource?.oneofKind === 'local' && choice.localLoadoutRevision && {
      expectedLocalLoadoutRef: choice.resource.local.loadoutRef,
      expectedLocalLoadoutRevision: choice.localLoadoutRevision,
    }),
  };
  const version = createHash('sha256').update(JSON.stringify(selection)).digest('hex');
  return { selection, version };
}

async function confirmedTask(services: NimiElectronAppBusinessServices, slotId: keyof typeof taskCapabilities, version: unknown, signal: AbortSignal) {
  const current = await taskSelection(services, slotId, signal);
  if (version !== current.version) throw new Error('The model changed during this task. Review the saved work and start a new task.');
  return current;
}

type ResearchMessage = NimiLocalAppTextTurnInput['messages'][number] & { outputVersion?: string | null };

function researchHistory(messages: ResearchMessage[], version: string): NimiLocalAppTextTurnInput['messages'] {
  return messages.map(({ outputVersion, turnItems, ...message }) => {
    if (!turnItems) return message;
    // Opaque reasoning is bound to the originating selection. Keep the answer
    // in the conversation even when that selection can no longer be verified.
    if (outputVersion !== version) {
      const text = turnItems.map(item => item.type === 'output' && item.output.type === 'text' ? item.output.text : '').join('');
      return { ...message, text };
    }
    return { ...message, turnItems: turnItems.map(item => item.type === 'output' && item.output.type === 'reasoning-continuity'
      ? { ...item, output: { ...item.output, carrier: { ...item.output.carrier,
        payload: continuityPayload(item.output.carrier.payload) } } } : item) };
  });
}

// These are private callbacks of the supervised notebook worker. There is no
// network listener, arbitrary SDK method selector, credential or model override.
// @nimi-authority: rule.nimi.sdks.feature-clients.local-app-text-behaviors
export async function notebookAI(
  services: NimiElectronAppBusinessServices,
  operation: string,
  value: unknown,
  signal: AbortSignal,
  delta: (text: string) => void,
): Promise<unknown> {
  signal.throwIfAborted();
  const data = value as Record<string, unknown>;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid notebook callback');
  const fields: Record<string, readonly string[]> = {
    'sources.transcriptionPlan': [],
    'podcast.plan': [],
    'research.complete': ['messages', 'maxTokens', 'temperature', 'responseFormat', 'podcastVersion'],
    'sources.describePicture': ['image', 'prompt'],
    'sources.embed': ['texts', 'purpose'],
    'sources.transcribe': ['audio', 'language', 'version'],
    'podcast.speak': ['text', 'voice', 'language', 'version'],
  };
  const allowed = fields[operation];
  if (!allowed || Object.keys(data).some(key => !allowed.includes(key))) throw new Error('Invalid notebook callback fields');
  if (operation === 'sources.transcriptionPlan') {
    return { version: (await taskSelection(services, 'transcribe', signal)).version };
  }
  if (operation === 'podcast.plan') {
    const [writing, speech] = await Promise.all([
      taskSelection(services, 'main', signal), taskSelection(services, 'speech', signal),
    ]);
    return { writing: writing.version, speech: speech.version };
  }
  if (operation === 'sources.describePicture') {
    if (typeof data.image !== 'string' || !data.image || data.image.length > 24 * 1024 * 1024 || typeof data.prompt !== 'string' || !data.prompt.trim()) {
      throw new Error('Invalid source picture description request');
    }
    const bytes = Buffer.from(data.image, 'base64');
    if (bytes.toString('base64') !== data.image || !bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
      throw new Error('Invalid source picture encoding');
    }
    const artifact = await services.ai.artifacts.uploadStream({ body: bytes, signal, mimeType: 'image/png' });
    signal.throwIfAborted();
    const result = await services.ai.scenario.execute({
      type: 'text-generate',
      messages: [{
        role: 'user', text: '', parts: [
          { type: 'text', text: data.prompt },
          { type: 'artifact-ref', artifactId: artifact.artifactId, mediaType: 'image/png' },
        ],
      }],
    }, { signal, selection: { slotId: 'main' } });
    signal.throwIfAborted();
    if (result.output.type !== 'text-generate' || result.output.finishReason !== 'stop') throw new Error('Source picture description did not complete');
    const text = result.output.items.filter(item => item.type === 'text').map(item => item.text).join('');
    if (!text.trim()) throw new Error('Source picture has no completed description');
    return { text };
  }
  if (operation === 'research.complete') {
    if (!Array.isArray(data.messages) || data.messages.length > 500) throw new Error('Invalid research messages');
    const { selection, version } = 'podcastVersion' in data
      ? await confirmedTask(services, 'main', data.podcastVersion, signal)
      : await taskSelection(services, 'main', signal);
    const input: NimiLocalAppTextTurnInput = {
      messages: researchHistory(data.messages, version),
      ...(data.maxTokens == null ? {} : { maxTokens: Number(data.maxTokens) }),
      ...(data.temperature == null ? {} : { temperature: Number(data.temperature) }),
      ...(data.responseFormat == null ? {} : { responseFormat: data.responseFormat as NimiLocalAppTextTurnInput['responseFormat'] }),
    };
    const result = await services.ai.scenario.execute({ type: 'text-generate', ...input }, { signal, selection });
    signal.throwIfAborted();
    if (result.output.type !== 'text-generate' || result.output.finishReason !== 'stop') throw new Error('Research response did not complete');
    const outputItems = result.output.items;
    if (outputItems.some(item => item.type === 'tool-call')) throw new Error('Notebook research did not request model tools');
    const text = outputItems.filter(item => item.type === 'text').map(item => item.text).join('');
    if (!text.trim()) throw new Error('Research response has no completed text');
    // This workflow uses the formal synchronous model step. Report its final
    // text once; no invented incremental model deltas or mode retry occurs.
    delta(text);
    return { text, outputVersion: version, outputItems: outputItems.map(item => item.type === 'reasoning-continuity'
      ? { ...item, carrier: { ...item.carrier, payload: Buffer.from(item.carrier.payload).toString('base64') } } : item) };
  }
  if (operation === 'sources.embed') {
    if (!Array.isArray(data.texts) || data.texts.length > 16 || data.texts.some(t => typeof t !== 'string')) throw new Error('Invalid source embedding batch');
    if (data.purpose !== 'retrieval-document' && data.purpose !== 'retrieval-query') throw new Error('Invalid embedding retrieval purpose');
    const result = await services.ai.scenario.execute({
      type: 'text-embed',
      inputs: data.texts,
      purpose: data.purpose,
    }, { signal, selection: { slotId: 'embed' } });
    signal.throwIfAborted();
    if (result.output.type !== 'text-embed' || !result.output.spaceId || result.output.vectors.length !== data.texts.length) throw new Error('Invalid embedding result');
    return { vectors: result.output.vectors, spaceId: result.output.spaceId };
  }
  let spec: NimiLocalAppScenarioJobSpec;
  let selection: Awaited<ReturnType<typeof taskSelection>>['selection'];
  if (operation === 'sources.transcribe') {
    if (typeof data.audio !== 'string' || data.audio.length > 44_800_000) throw new Error('Invalid transcription input');
    const bytes = Buffer.from(data.audio, 'base64');
    if (!bytes.length || bytes.length > 32 * 1024 * 1024) throw new Error('Transcription clip exceeds 32 MiB');
    selection = (await confirmedTask(services, 'transcribe', data.version, signal)).selection;
    const uploaded = await services.ai.artifacts.uploadStream({ body: bytes, signal, mimeType: 'audio/wav' });
    signal.throwIfAborted();
    spec = {
      type: 'speech-transcribe',
      mimeType: 'audio/wav',
      language: String(data.language || ''),
      prompt: '',
      responseFormat: '',
      inputs: [{ role: 'source', mediaKind: 'audio', ref: { artifactId: uploaded.artifactId } }],
    };
  } else if (operation === 'podcast.speak') {
    if (typeof data.text !== 'string' || !data.text.trim() || data.text.length > 32_000) throw new Error('Invalid podcast dialogue');
    selection = (await confirmedTask(services, 'speech', data.version, signal)).selection;
    // Use the configured model's output format. Notebook decodes the returned
    // artifact and owns the final MP3 export after assembling all speakers.
    spec = {
      type: 'speech-synthesize',
      text: data.text,
      language: String(data.language || ''),
      audioFormat: '',
      emotion: '',
      voiceRef: data.voice ? { type: 'preset', id: String(data.voice) } : null,
      timingMode: 'none',
      voiceRenderHints: null,
    };
  } else throw new Error('Unknown notebook business callback');
  const submitted = await services.ai.scenarioJobs.submit(spec, { selection });
  const jobId = submitted.job.jobId;
  const observation = {
    runtime: { ai: createNimiLocalAppRuntimeScenarioJobClient(services.ai) },
    jobId,
    signal,
    cancelSignal: signal,
    abortReason: 'Notebook work canceled',
  };
  if (operation === 'sources.transcribe') {
    const result = await observeRuntimeSpeechTranscribe(observation);
    if (!result.ok) throw result.error;
    signal.throwIfAborted();
    const transcript = result.output.transcription;
    return transcript ? { ...transcript } : { text: result.output.text, status: 'transcribed' };
  }
  const result = await observeRuntimeSpeechSynthesize(observation);
  if (!result.ok) throw result.error;
  signal.throwIfAborted();
  const artifact = result.output.artifacts.find(a => a.mimeType.startsWith('audio/'));
  if (!artifact?.artifactId) throw new Error('Podcast synthesis returned no audio');
  const audio = await services.ai.artifacts.read(artifact.artifactId);
  signal.throwIfAborted();
  return { audio: Buffer.from(audio.bytes).toString('base64'), mimeType: audio.mimeType };
}

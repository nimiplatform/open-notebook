import assert from 'node:assert/strict';
import { test } from 'node:test';
import { notebookAI } from '../../dist-electron/notebook-ai.js';

test('describes a source using its uploaded artifact in the configured main text slot', async () => {
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/v1YAAAAASUVORK5CYII=', 'base64');
  const signal = new AbortController().signal;
  const services = { ai: {
    artifacts: { uploadStream: async (input) => {
      assert.deepEqual(input, { body: bytes, signal, mimeType: 'image/png' });
      return { artifactId: 'uploaded-picture' };
    } },
    scenario: { execute: async (input, options) => {
      assert.equal(input.type, 'text-generate');
      assert.deepEqual(options.selection, { slotId: 'main' });
      assert.deepEqual(input.messages[0].parts, [
        { type: 'text', text: 'Read the sign' },
        { type: 'artifact-ref', artifactId: 'uploaded-picture', mediaType: 'image/png' },
      ]);
      assert.equal(options.signal, signal);
      return { output: { type: 'text-generate', finishReason: 'stop', items: [{ type: 'text', text: 'A sign' }] } };
    } },
  } };
  const result = await notebookAI(services, 'sources.describePicture', {
    image: bytes.toString('base64'), prompt: 'Read the sign',
  }, signal, () => {});
  assert.deepEqual(result, { text: 'A sign' });
});

test('embeds source chunks using the embed slot selection', async () => {
  const signal = new AbortController().signal;
  const services = { ai: {
    scenario: { execute: async (input, options) => {
      assert.equal(input.type, 'text-embed');
      assert.deepEqual(options.selection, { slotId: 'embed' });
      assert.deepEqual(input.inputs, ['alpha', 'beta']);
      return { output: { type: 'text-embed', spaceId: 'space-1', vectors: [[0.1], [0.2]] } };
    } },
  } };
  const result = await notebookAI(services, 'sources.embed', {
    texts: ['alpha', 'beta'],
    purpose: 'retrieval-document',
  }, signal, () => {});
  assert.deepEqual(result, { vectors: [[0.1], [0.2]], spaceId: 'space-1' });
});

test('transcribes audio by uploading an artifact and submitting inputs with the transcribe slot', async () => {
  const wav = Buffer.from('RIFF....WAVEfmt ', 'ascii');
  const signal = new AbortController().signal;
  let submittedSpec;
  let submittedOptions;
  const completedJob = {
    jobId: 'job-tr-1',
    scenarioType: 'speech-transcribe',
    status: 'completed',
    progressPercent: 100,
    progressCurrentStep: 1,
    progressTotalSteps: 1,
    reasonCode: '',
    reasonDetail: '',
    traceId: 'trace-tr-1',
    artifacts: [],
    transcription: { status: 'transcribed', text: 'Spoken research summary', words: [], language: 'en' },
  };
  const services = { ai: {
    artifacts: {
      uploadStream: async (input) => {
        assert.deepEqual(input, { body: wav, signal, mimeType: 'audio/wav' });
        return { artifactId: 'uploaded-wav-1' };
      },
    },
    scenarioJobs: {
      submit: async (spec, options) => {
        submittedSpec = spec;
        submittedOptions = options;
        return { job: completedJob };
      },
      get: async () => ({ job: completedJob }),
      subscribe: async () => ({
        async *[Symbol.asyncIterator]() {
          yield { eventType: 'completed', job: completedJob };
        },
        async cancel() {},
      }),
      cancel: async () => ({ job: completedJob }),
    },
  } };
  let revision = 'local-a';
  services.aiConfig = { get: async ({ slotId }) => {
    assert.equal(slotId, 'transcribe');
    return { revision: '1', effectiveSelections: [{ capabilityContract: 'audio.transcribe', state: 'ready',
      resource: { oneofKind: 'local', local: { loadoutRef: 'audio' } }, localLoadoutRevision: revision }] };
  } };
  const plan = await notebookAI(services, 'sources.transcriptionPlan', {}, signal, () => {});
  const result = await notebookAI(services, 'sources.transcribe', {
    version: plan.version,
    audio: wav.toString('base64'),
    language: 'en',
  }, signal, () => {});
  assert.equal(submittedSpec.type, 'speech-transcribe');
  assert.deepEqual(submittedSpec.inputs, [{ role: 'source', mediaKind: 'audio', ref: { artifactId: 'uploaded-wav-1' } }]);
  assert.deepEqual(submittedOptions, { selection: {
    slotId: 'transcribe', expectedRevision: '1', expectedLocalLoadoutRef: 'audio', expectedLocalLoadoutRevision: 'local-a',
  } });
  revision = 'local-b';
  await assert.rejects(notebookAI(services, 'sources.transcribe', {
    version: plan.version, audio: wav.toString('base64'),
  }, signal, () => {}), /model changed/);
  const retry = await notebookAI(services, 'sources.transcriptionPlan', {}, signal, () => {});
  assert.notEqual(retry.version, plan.version);
  assert.equal(result.text, 'Spoken research summary');
});

test('notebook follow-ups keep ordered reasoning only for the same main selection', async () => {
  let revision = 'one';
  const requests = [];
  const items = [
    { type: 'reasoning-continuity', carrier: { kind: 'opaque', version: 1, payload: [0, 255] } },
    { type: 'text', text: 'Notebook ' }, { type: 'text', text: 'answer' },
  ];
  const services = {
    aiConfig: { get: async ({ slotId }) => {
      assert.equal(slotId, 'main');
      return { revision, effectiveSelections: [{ capabilityContract: 'text.generate', state: 'ready' }] };
    } },
    ai: { scenario: { execute: async (input, { selection }) => {
      assert.deepEqual(selection, { slotId: 'main', expectedRevision: revision });
      requests.push(input.messages);
      return { output: { type: 'text-generate', finishReason: 'stop', items } };
    } } },
  };
  const run = messages => notebookAI(services, 'research.complete', { messages }, new AbortController().signal, () => {});
  const question = { role: 'user', text: 'Question' };
  const first = await run([question]);
  const history = {
    role: 'assistant', text: '', outputVersion: first.outputVersion,
    turnItems: first.outputItems.map(output => ({ type: 'output', output })),
  };
  const same = await run([history, question]);
  assert.equal(first.outputVersion, same.outputVersion);
  assert.deepEqual(requests[1][0], { role: 'assistant', text: '', turnItems: items.map(output => ({ type: 'output', output })) });
  revision = 'two';
  const changed = await run([history, question]);
  assert.notEqual(changed.outputVersion, first.outputVersion);
  const visible = { role: 'assistant', text: 'Notebook answer' };
  assert.deepEqual(requests[2], [visible, question]);
  await run([{ ...history, outputVersion: null }, question]);
  assert.deepEqual(requests[3], [visible, question]);
  assert.equal(history.turnItems[0].output.carrier.payload, 'AP8=');
});

test('a podcast pins writing and speech separately before the first outline', async () => {
  const signal = new AbortController().signal;
  const revisions = { main: 'one', speech: 'two' };
  const services = {
    aiConfig: { get: async ({ slotId }) => ({
      revision: revisions[slotId], effectiveSelections: [{
        capabilityContract: slotId === 'main' ? 'text.generate' : 'audio.synthesize', state: 'ready',
      }],
    }) },
    ai: { scenario: { execute: async (_, options) => {
      assert.deepEqual(options.selection, { slotId: 'main', expectedRevision: 'one' });
      return { output: { type: 'text-generate', finishReason: 'stop', items: [{ type: 'text', text: 'outline' }] } };
    } } },
  };
  const run = (op, input) => notebookAI(services, op, input, signal, () => {});
  const plan = await run('podcast.plan', {});
  revisions.speech = 'three';
  const writing = { messages: [{ role: 'user', text: 'outline' }], podcastVersion: plan.writing };
  assert.equal((await run('research.complete', writing)).text, 'outline');
  await assert.rejects(run('podcast.speak', { text: 'line', version: plan.speech }), /model changed/);
  revisions.main = 'four';
  await assert.rejects(run('research.complete', writing), /model changed/);
  const retry = await run('podcast.plan', {});
  assert.notEqual(retry.writing, plan.writing);
  assert.notEqual(retry.speech, plan.speech);
});

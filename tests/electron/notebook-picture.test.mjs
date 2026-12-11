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
  const result = await notebookAI(services, 'sources.transcribe', {
    audio: wav.toString('base64'),
    language: 'en',
  }, signal, () => {});
  assert.equal(submittedSpec.type, 'speech-transcribe');
  assert.deepEqual(submittedSpec.inputs, [{ role: 'source', mediaKind: 'audio', ref: { artifactId: 'uploaded-wav-1' } }]);
  assert.deepEqual(submittedOptions, { selection: { slotId: 'transcribe' } });
  assert.equal(result.text, 'Spoken research summary');
});

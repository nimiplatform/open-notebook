import assert from 'node:assert/strict';
import { test } from 'node:test';
import { notebookAI } from '../../dist-electron/notebook-ai.js';

test('describes a source using its uploaded artifact in the configured text scenario', async () => {
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/v1YAAAAASUVORK5CYII=', 'base64');
  const signal = new AbortController().signal;
  const services = { ai: {
    artifacts: { upload: async (input) => {
      assert.deepEqual(input, { bytes, mimeType: 'image/png' });
      return { artifactId: 'uploaded-picture' };
    } },
    scenario: { execute: async (input, options) => {
      assert.equal(input.type, 'text-generate');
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

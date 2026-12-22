// Demo agent: NOT AI. It only writes one file so the NEAPS flow can be tried.
import { appendFileSync } from 'node:fs';
import { askNeaps } from './ask-client.js';
import { setTimeout as wait } from 'node:timers/promises';

let prompt = '';
for await (const chunk of process.stdin) prompt += chunk;
if (process.argv.includes('--plan')) {
  await wait(700);
  console.log(JSON.stringify({
    note: 'Sample suggestions, not from AI.',
    tickets: [{ title: 'First sample ticket', body: 'First sample details' }, { title: 'Second sample ticket', body: 'Second sample details' }],
  }));
  process.exit(0);
}
if (!process.argv.includes('--chat')) console.log('Demo agent started (simulation, not AI)');
await wait(700);
if (process.argv.includes('--chat')) {
  const last = prompt.split('User:\n').pop().trim();
  console.log('→ Reading the project (simulation)');
  await wait(700);
  console.log(`This is a sample answer, not from AI. Your message: ${last.replaceAll('\n', ' ')}`);
  process.exit(0);
}
if (process.argv.includes('--review')) {
  console.log('This is a sample check. The demo agent does not actually read the code.');
  process.exit(0);
}
// Write "try permission" in a ticket to see the permission buttons. The command is not actually run.
if (/try permission/i.test(prompt)) {
  const allow = await askNeaps(process.env.NEAPS_ASK_URL, 'Bash', { command: 'npm test', description: 'Sample permission request' });
  console.log(allow ? 'Permission granted' : 'Permission denied');
}
console.log('Writing NEAPS-DEMO.md');
appendFileSync('NEAPS-DEMO.md', `# Demo agent result\n\n${prompt.trim()}\n\n`);
await wait(700);
console.log('Done');

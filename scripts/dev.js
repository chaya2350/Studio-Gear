// Starts the backend and the frontend dev server together, on Windows, Mac or Linux.
// Usage, from the project folder: npm run dev   (Ctrl+C stops both)
const { spawn } = require('child_process');
const path = require('path');

const root = path.join(__dirname, '..');
const children = [
  ['שרת', 'node index.js', path.join(root, 'backend')],
  ['ממשק', 'npx ng serve', path.join(root, 'frontend')]
].map(([name, command, cwd]) => {
  const child = spawn(command, { cwd, shell: true, stdio: 'inherit' });
  child.on('exit', (code) => {
    console.log(`[${name}] נעצר (${code ?? 'signal'})`);
    stopAll();
  });
  return child;
});

let stopping = false;
function stopAll() {
  if (stopping) return;
  stopping = true;
  for (const child of children) if (child.exitCode === null) child.kill();
}
process.on('SIGINT', stopAll);
process.on('SIGTERM', stopAll);

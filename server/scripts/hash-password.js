// Prints a password hash for use in a SQL INSERT/UPDATE on users.password_hash.
//   npm run hash-password                 (prompts, input hidden)
//   printf '%s' "$PW" | npm run hash-password --silent
import { hashPassword, validatePassword } from '../src/passwords.js';

function readHidden(prompt) {
  return new Promise((resolve) => {
    process.stderr.write(prompt);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');
    let buf = '';
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\u0003') process.exit(130);
        if (ch === '\r' || ch === '\n') {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdin.off('data', onData);
          process.stderr.write('\n');
          return resolve(buf);
        }
        buf = ch === '\u007f' ? buf.slice(0, -1) : buf + ch;
      }
    };
    process.stdin.on('data', onData);
  });
}

async function readPiped() {
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  return data.replace(/\r?\n$/, '');
}

let password;
if (process.stdin.isTTY) {
  password = await readHidden('Password (12-128 characters): ');
  if (password !== (await readHidden('Repeat password: '))) {
    console.error('The two passwords do not match.');
    process.exit(1);
  }
} else {
  password = await readPiped();
}

if (!validatePassword(password)) {
  console.error('Password must be between 12 and 128 characters.');
  process.exit(1);
}
console.log(await hashPassword(password));

// Messages and outputs of the release scripts. In GitHub Actions, errors and
// warnings become annotations of the run and outputs go to $GITHUB_OUTPUT;
// elsewhere they are printed.
import { appendFileSync } from 'node:fs';

const inActions = process.env.GITHUB_ACTIONS === 'true';

// Workflow commands end at a line break, so the message is escaped.
const escape = (message) =>
  message.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

export function report(level, message) {
  if (inActions && level !== 'info') {
    console.log(`::${level}::${escape(message)}`);
  } else {
    console.log(level === 'info' ? message : `${level}: ${message}`);
  }
}

// Every value is a version, a dist-tag, a checksum, a number, a file name,
// or a path, none of them with a line break.
export function setOutputs(outputs) {
  const lines = Object.entries(outputs).map(([key, value]) => {
    if (/[\r\n]/.test(String(value))) {
      throw new Error(`The output ${key} has a line break.`);
    }
    return `${key}=${value}\n`;
  });
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, lines.join(''));
  }
}

// Verdeckte Eingabe im Terminal (für Passwörter).

export function frageVerdeckt(text: string): Promise<string> {
  return new Promise((ok) => {
    const stdin = process.stdin;
    process.stdout.write(text);
    let eingabe = '';
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const weiter = (zeichen: string) => {
      for (const z of zeichen) {
        if (z === '\r' || z === '\n') {
          stdin.setRawMode?.(false);
          stdin.pause();
          stdin.off('data', weiter);
          process.stdout.write('\n');
          ok(eingabe);
          return;
        }
        if (z === '\u0003') process.exit(130);
        if (z === '\u007f') eingabe = eingabe.slice(0, -1);
        else eingabe += z;
      }
    };
    stdin.on('data', weiter);
  });
}

export async function neuesPasswort(): Promise<string> {
  const p1 = await frageVerdeckt('Passwort (mind. 12 Zeichen): ');
  const p2 = await frageVerdeckt('Wiederholen: ');
  if (p1 !== p2) {
    console.error('Die Eingaben stimmen nicht überein.');
    process.exit(1);
  }
  return p1;
}

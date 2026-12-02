// Fails early with a clear message when the local LiveKit server is not running.
export default async function globalSetup(): Promise<void> {
  try {
    const response = await fetch('http://127.0.0.1:7880/');
    if (!response.ok) throw new Error(`status ${response.status}`);
  } catch {
    throw new Error(
      'The local LiveKit server is not reachable on 127.0.0.1:7880. ' +
        'Start Docker Desktop and run "pnpm services:up", then try again.',
    );
  }
}

/**
 * The state shown when the Rhyme Index did not load. A player is told what to
 * do next and the error goes to the console; under `npm run dev`, where the index
 * is most likely unbuilt, the error and the command are both on screen.
 */

export function LoadError({ message }: { message: string }) {
  return (
    <section className="panel" role="alert">
      <h2 className="panel__title">Couldn’t load the puzzle.</h2>
      {import.meta.env.DEV ? (
        <>
          <p className="panel__body">{message}</p>
          <p className="panel__note">
            Build the index first with <code>npm run build:index</code>, then reload.
          </p>
        </>
      ) : (
        <p className="panel__body">
          Check your connection and reload the page. If that doesn’t work, try again later.
        </p>
      )}
    </section>
  );
}

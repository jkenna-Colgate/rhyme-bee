/**
 * The state the shell shows when the Rhyme Index did not load, worded for
 * whoever is reading it (#330).
 *
 * In the built game that is a player, who is told what to do next. The error
 * itself talks about an index and an HTTP status, so it goes to the console (see
 * `useRhymeIndex.ts`) and not to them. Under `npm run dev` the index is most
 * likely not built yet, so both the error and the command are on screen.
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

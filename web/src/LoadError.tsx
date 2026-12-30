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

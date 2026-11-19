export default function ContentLoading() {
  return (
    <main className="mx-auto w-full max-w-6xl animate-pulse" role="status" aria-label="Cargando Gestión de Contenido">
      <div className="h-10 w-80 max-w-full rounded bg-gray-200" />
      <div className="mt-3 h-5 w-96 max-w-full rounded bg-gray-200" />
      <div className="mt-5 h-px bg-gray-200" />
      <div className="mt-5 space-y-5">
        {[1, 2, 3, 4].map((item) => (
          <div key={item} className="h-24 rounded bg-gray-100" />
        ))}
      </div>
      <span className="sr-only">Cargando contenido...</span>
    </main>
  );
}

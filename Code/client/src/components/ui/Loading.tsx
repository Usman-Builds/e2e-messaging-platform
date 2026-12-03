export default function Loading({ label = "Loading..." }: { label?: string }) {
  return (
    <div className="flex h-screen w-screen items-center justify-center bg-bg text-muted">
      {label}
    </div>
  );
}

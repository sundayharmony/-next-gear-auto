export default function BookingLoading() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div className="flex flex-col items-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-hairline border-t-violet-600" />
        <p className="text-sm text-ink-dim">Loading booking...</p>
      </div>
    </div>
  );
}

export function EmptyState({ title = "No records", copy = "Nothing to show yet." }) {
  return (
    <section className="empty-state">
      <h3>{title}</h3>
      <p>{copy}</p>
    </section>
  );
}

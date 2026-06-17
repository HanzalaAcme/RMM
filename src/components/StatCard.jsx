export function StatCard({ label, value, helper, icon: Icon }) {
  return (
    <section className="stat-card">
      {Icon ? <Icon size={20} aria-hidden="true" /> : null}
      <span>{label}</span>
      <strong>{value}</strong>
      {helper ? <small>{helper}</small> : null}
    </section>
  );
}

export default function ModuleHeader({ eyebrow, title, description, action }) {
  return (
    <section className="module-header">
      <div>
        <span>{eyebrow}</span>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </section>
  );
}

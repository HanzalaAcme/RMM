function cx(...values) {
  return values.filter(Boolean).join(" ");
}

export default function EmptyModule({ icon: Icon, title, copy, action, framed = false }) {
  return (
    <section className={cx("module-empty", framed && "panel")}>
      <Icon size={24} />
      <div>
        <h2>{title}</h2>
        <p>{copy}</p>
        {action}
      </div>
    </section>
  );
}

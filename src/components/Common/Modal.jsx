export function Modal({ children, onClose }) {
  return (
    <div className="modal-backdrop" role="presentation">
      <section className="modal">
        {children}
        {onClose ? <button type="button" onClick={onClose}>Close</button> : null}
      </section>
    </div>
  );
}

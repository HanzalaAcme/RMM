export function RoleSelector({ value, roles = [], onChange }) {
  return (
    <select value={value} onChange={(event) => onChange?.(event.target.value)} aria-label="Role">
      {roles.map((role) => <option key={role} value={role}>{role}</option>)}
    </select>
  );
}

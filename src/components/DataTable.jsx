export function DataTable({ columns = [], rows = [], getRowKey = (_, index) => index, onRowClick }) {
  return (
    <table className="data-table">
      <thead>
        <tr>{columns.map((column) => <th key={column.key}>{column.label}</th>)}</tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={getRowKey(row, index)} onClick={() => onRowClick?.(row)}>
            {columns.map((column) => <td key={column.key}>{column.render ? column.render(row) : row[column.key]}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

import { useMemo } from "react";
import { CheckCircle2, Clock, Plus, RotateCcw } from "lucide-react";
import EmptyModule from "../../components/Common/EmptyModule.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";

function cx(...values) {
  return values.filter(Boolean).join(" ");
}

function formatDate(value) {
  if (!value) return "No due date";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

export default function TaskBoard({ tasks = [], summary, selectedTask, onSelect, onCreate, onComplete, onReopen, filter = "All", onFilterChange }) {
  const openTasks = tasks.filter((task) => !["Completed", "Done", "Cancelled"].includes(task.status));
  const handleRowKeyDown = (event, task) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(task);
    }
  };

  const filteredTasks = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return tasks.filter((task) => {
      const day = (task.due_at || "").slice(0, 10);
      if (filter === "Today") return day === today && !["Completed", "Done", "Cancelled"].includes(task.status);
      if (filter === "Upcoming") return task.due_at && day > today && !["Completed", "Done", "Cancelled"].includes(task.status);
      if (filter === "Overdue") return task.is_overdue || task.status === "Overdue";
      if (filter === "Completed") return ["Completed", "Done"].includes(task.status);
      return true;
    });
  }, [filter, tasks]);
  return (
    <section className="panel planner-card planner-task-board">
      <div className="panel-heading">
        <div>
          <span>Today's tasks</span>
          <h2>Task board</h2>
        </div>
        <button className="small-action" type="button" onClick={onCreate}><Plus size={15} /> Add task</button>
      </div>
      <div className="planner-mini-metrics">
        <div><span>Open</span><strong>{summary?.open_tasks ?? summary?.open ?? openTasks.length}</strong></div>
        <div><span>Due today</span><strong>{summary?.tasks_due_today ?? summary?.due_today ?? 0}</strong></div>
        <div><span>Overdue</span><strong>{summary?.overdue_tasks ?? summary?.overdue ?? 0}</strong></div>
      </div>
      <div className="segmented-mini planner-filter-tabs" role="tablist" aria-label="Task filters">
        {["Today", "Upcoming", "Overdue", "Completed", "All"].map((item) => (
          <button className={filter === item ? "active" : ""} type="button" key={item} onClick={() => onFilterChange?.(item)}>{item}</button>
        ))}
      </div>
      {tasks.length === 0 ? (
        <EmptyModule icon={Clock} title="No planner tasks" copy="Create a task or schedule a meeting to start planning recruitment work." />
      ) : filteredTasks.length === 0 ? (
        <EmptyModule icon={Clock} title={`No ${filter.toLowerCase()} tasks`} copy="Change the filter or add a task for this recruitment plan." />
      ) : (
        <div className="planner-scroll-list" aria-label="Recruitment tasks">
          {filteredTasks.map((task) => (
            <div
              className={cx("planner-task-row", selectedTask?.id === task.id && "selected", task.is_overdue && "overdue")}
              key={task.id}
              role="button"
              tabIndex={0}
              onClick={() => onSelect(task)}
              onKeyDown={(event) => handleRowKeyDown(event, task)}
            >
              <span className="planner-row-main">
                <strong>{task.title}</strong>
                <small>{task.assigned_to || "Unassigned"} - due {formatDate(task.due_at)}</small>
              </span>
              <span className="planner-row-meta">
                <StatusPill value={task.priority} />
                <StatusPill value={task.status} />
              </span>
              <span className="planner-row-actions">
                {["Completed", "Done"].includes(task.status) ? (
                  <button className="icon-mini" type="button" aria-label={`Reopen ${task.title}`} onClick={(event) => { event.stopPropagation(); onReopen(task); }}>
                    <RotateCcw size={15} />
                  </button>
                ) : (
                  <button className="icon-mini" type="button" aria-label={`Complete ${task.title}`} onClick={(event) => { event.stopPropagation(); onComplete(task); }}>
                    <CheckCircle2 size={15} />
                  </button>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

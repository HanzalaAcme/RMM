import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, CalendarClock, CheckSquare, History, Loader2, RefreshCcw, Users } from "lucide-react";
import ModuleHeader from "../../components/Common/ModuleHeader.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";
import TaskBoard from "./TaskBoard.jsx";
import TaskDetailDrawer from "./TaskDetailDrawer.jsx";
import TaskFormDialog from "./TaskFormDialog.jsx";
import RecruitmentCalendar from "./RecruitmentCalendar.jsx";
import CalendarEventDrawer from "./CalendarEventDrawer.jsx";
import MeetingsPanel from "./MeetingsPanel.jsx";
import MeetingSchedulerDialog from "./MeetingSchedulerDialog.jsx";
import MeetingDetailDrawer from "./MeetingDetailDrawer.jsx";
import HiringActivityTimeline from "./HiringActivityTimeline.jsx";
import RecommendedInterviews from "./RecommendedInterviews.jsx";
import CalendarEventDialog from "./CalendarEventDialog.jsx";
import {
  cancelMeeting,
  completeMeeting,
  completeTask,
  createCalendarEvent,
  createMeeting,
  createTask,
  deleteTask,
  getPlanner,
  reopenTask,
  rescheduleMeeting,
  updateCalendarEvent,
  updateTask
} from "./planner.api.js";

function metricCards(summary = {}) {
  return [
    { label: "Due today", value: summary.tasks_due_today || 0, icon: CheckSquare },
    { label: "Overdue", value: summary.overdue_tasks || 0, icon: History },
    { label: "Meetings today", value: summary.meetings_today || 0, icon: CalendarClock },
    { label: "Awaiting scheduling", value: summary.interviews_awaiting_scheduling || 0, icon: Users }
  ];
}

function clampPercent(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function PlannerOverviewCard({ summary = {}, onNavigate }) {
  const taskMix = summary.task_mix || {};
  const completed = (taskMix.Completed || 0) + (taskMix.Done || 0);
  const open = summary.open_tasks || 0;
  const overdue = summary.overdue_tasks || 0;
  const total = Math.max(1, completed + open + overdue);
  const completion = clampPercent((completed / total) * 100);
  return (
    <section className="panel planner-card planner-hero-card">
      <div className="panel-heading">
        <div>
          <span>Planning progress</span>
          <h2>Recruitment workload</h2>
        </div>
        <button className="small-action ghost-action" type="button" onClick={() => onNavigate("interviews")}>
          Manage <ArrowUpRight size={14} />
        </button>
      </div>
      <div className="planner-gauge-shell">
        <div className="planner-gauge" style={{ "--planner-progress": `${completion}%` }}>
          <div className="planner-gauge-center">
            <strong>{completion}%</strong>
            <span>Plan completed</span>
          </div>
        </div>
      </div>
      <div className="planner-hero-stats">
        <button type="button" onClick={() => onNavigate("planner?filter=today")} aria-label={`Open due today planner tasks: ${summary.tasks_due_today || 0}`}>
          <strong>{summary.tasks_due_today || 0}</strong><span>Due today</span>
        </button>
        <button type="button" onClick={() => onNavigate("planner?date=today")} aria-label={`Open today's planner meetings: ${summary.meetings_today || 0}`}>
          <strong>{summary.meetings_today || 0}</strong><span>Meetings today</span>
        </button>
        <button type="button" onClick={() => onNavigate("interviews?filter=needs-scheduling")} aria-label={`Open interviews awaiting scheduling: ${summary.interviews_awaiting_scheduling || 0}`}>
          <strong>{summary.interviews_awaiting_scheduling || 0}</strong><span>Awaiting scheduling</span>
        </button>
      </div>
    </section>
  );
}

function PlannerActivityCard({ tasks = [], meetings = [], events = [] }) {
  const bars = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return Array.from({ length: 7 }, (_, index) => {
      const day = new Date(start);
      day.setDate(start.getDate() + index);
      const key = day.toISOString().slice(0, 10);
      const count =
        tasks.filter((item) => (item.due_at || "").slice(0, 10) === key).length +
        meetings.filter((item) => (item.start_at || "").slice(0, 10) === key).length +
        events.filter((item) => (item.start_at || "").slice(0, 10) === key).length;
      return {
        key,
        label: new Intl.DateTimeFormat("en", { day: "numeric" }).format(day),
        weekday: new Intl.DateTimeFormat("en", { weekday: "short" }).format(day),
        count
      };
    });
  }, [tasks, meetings, events]);
  const max = Math.max(1, ...bars.map((item) => item.count));
  return (
    <section className="panel planner-card planner-activity-card">
      <div className="panel-heading">
        <div>
          <span>Task progress</span>
          <h2>Weekly workload</h2>
        </div>
      </div>
      <div className="planner-bar-chart" aria-label="Weekly planner activity">
        {bars.map((item) => (
          <div className="planner-bar-column" key={item.key}>
            <div className="planner-bar-track">
              <div className="planner-bar-fill" style={{ height: `${Math.max(12, (item.count / max) * 100)}%` }}>
                <span>{item.count}</span>
              </div>
            </div>
            <small>{item.label}</small>
            <span>{item.weekday}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function RecruitmentPlannerPage({ data: initialData, bootstrap, role, onNavigate }) {
  const [data, setData] = useState(initialData || null);
  const [loading, setLoading] = useState(!initialData);
  const [error, setError] = useState("");
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [selectedEventId, setSelectedEventId] = useState(null);
  const [selectedMeetingId, setSelectedMeetingId] = useState(null);
  const [selectedDate, setSelectedDate] = useState("");
  const [taskDialogOpen, setTaskDialogOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [eventDialogOpen, setEventDialogOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState(null);
  const [meetingDialogOpen, setMeetingDialogOpen] = useState(false);
  const [editingMeeting, setEditingMeeting] = useState(null);
  const [scheduleSeed, setScheduleSeed] = useState(null);
  const [taskFilter, setTaskFilter] = useState("All");
  const [eventTypeFilter, setEventTypeFilter] = useState("All");
  const todayKey = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const nextFilter = params.get("filter");
    const nextEventType = params.get("event_type");
    const nextDate = params.get("date");
    setTaskFilter(nextFilter === "today" ? "Today" : nextFilter === "overdue" ? "Overdue" : nextFilter === "upcoming" ? "Upcoming" : nextFilter === "completed" ? "Completed" : "All");
    setEventTypeFilter(nextEventType || "All");
    if (nextDate === "today") setSelectedDate(new Date().toISOString().slice(0, 10));
    else if (nextDate && /^\d{4}-\d{2}-\d{2}$/.test(nextDate)) setSelectedDate(nextDate);
  }, []);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const next = await getPlanner({ limit: 100, event_type: eventTypeFilter !== "All" ? eventTypeFilter : undefined });
      setData(next);
      setSelectedTaskId((current) => current || next.tasks?.[0]?.id || null);
      setSelectedEventId((current) => current || next.events?.[0]?.id || null);
      setSelectedMeetingId((current) => current || next.meetings?.[0]?.id || null);
    } catch (err) {
      setError(err.message || "Planner could not load");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [eventTypeFilter]);

  const users = bootstrap?.masterData?.users || bootstrap?.masterData?.master_data?.users || [];
  const tasks = data?.tasks || [];
  const events = data?.events || [];
  const meetings = data?.meetings || [];
  const timelineItems = data?.timeline || [];
  const candidates = useMemo(() => {
    const byId = new Map();
    (data?.recommended_interviews || []).forEach((item) => {
      if (item.candidate_id) byId.set(item.candidate_id, { id: item.candidate_id, full_name: item.candidate_name });
    });
    meetings.forEach((meeting) => {
      if (meeting.candidate_id) byId.set(meeting.candidate_id, { id: meeting.candidate_id, full_name: meeting.candidate_name });
    });
    return [...byId.values()].filter((item) => item.id && item.full_name);
  }, [data?.recommended_interviews, meetings]);
  const requisitions = bootstrap?.requisitions || [];
  const dateFilteredTasks = selectedDate ? tasks.filter((task) => (task.due_at || "").slice(0, 10) === selectedDate) : tasks;
  const dateFilteredEvents = selectedDate ? events.filter((event) => (event.start_at || "").slice(0, 10) === selectedDate) : events;
  const dateFilteredMeetings = selectedDate ? meetings.filter((meeting) => (meeting.start_at || "").slice(0, 10) === selectedDate) : meetings;
  const dateFilteredTimeline = selectedDate ? timelineItems.filter((item) => (item.occurred_at || "").slice(0, 10) === selectedDate) : timelineItems;
  const selectedTask = tasks.find((task) => task.id === selectedTaskId) || dateFilteredTasks[0] || tasks[0] || null;
  const selectedEvent = events.find((event) => event.id === selectedEventId) || dateFilteredEvents[0] || events[0] || null;
  const selectedMeeting = meetings.find((meeting) => meeting.id === selectedMeetingId) || dateFilteredMeetings[0] || meetings[0] || null;
  const cards = useMemo(() => metricCards(data?.summary), [data]);

  function handleDateSelect(nextDate) {
    setSelectedDate(nextDate);
    if (nextDate && nextDate !== todayKey && taskFilter === "Today") {
      setTaskFilter("All");
    }
  }

  async function refreshAfter(action) {
    setError("");
    try {
      await action();
      await load();
    } catch (err) {
      setError(err.message || "Planner action failed");
    }
  }

  async function submitTask(payload) {
    await refreshAfter(async () => {
      const result = editingTask ? await updateTask(editingTask.id, payload) : await createTask(payload);
      setSelectedTaskId(result.task?.id || null);
      setTaskDialogOpen(false);
      setEditingTask(null);
    });
  }

  async function submitEvent(payload) {
    await refreshAfter(async () => {
      const result = editingEvent ? await updateCalendarEvent(editingEvent.id, payload) : await createCalendarEvent(payload);
      setSelectedEventId(result.event?.id || null);
      setEventDialogOpen(false);
      setEditingEvent(null);
    });
  }

  async function submitMeeting(payload) {
    const seeded = scheduleSeed ? {
      candidate_id: scheduleSeed.candidate_id,
      requisition_id: scheduleSeed.requisition_id,
      application_id: scheduleSeed.application_id,
      title: `Interview planning: ${scheduleSeed.candidate_name}`,
      agenda: `Review ${scheduleSeed.candidate_name} for ${scheduleSeed.req_code} and confirm next interview slot.`,
      ...payload
    } : payload;
    await refreshAfter(async () => {
      const result = editingMeeting
        ? await rescheduleMeeting(editingMeeting.id, { start_at: seeded.start_at, duration_minutes: seeded.duration_minutes, timezone: seeded.timezone })
        : await createMeeting(seeded);
      setSelectedMeetingId(result.meeting?.id || null);
      setMeetingDialogOpen(false);
      setScheduleSeed(null);
      setEditingMeeting(null);
    });
  }

  return (
    <>
      <ModuleHeader
        eyebrow="Planning command center"
        title="Planning Module"
        description="Plan hiring tasks, calendar checkpoints, recruitment meetings, interview scheduling, and activity history from live tenant data."
      />
      {error && <div className="form-error-summary">{error}</div>}
      <div className="planner-toolbar planner-toolbar-dashboard">
        <div className="planner-summary-strip planner-summary-strip-dashboard">
          {cards.map((card) => {
            const Icon = card.icon;
            return (
              <button className="planner-kpi" type="button" key={card.label} onClick={() => card.label.includes("Awaiting") ? onNavigate("interviews") : null}>
                <Icon size={18} />
                <span>{card.label}</span>
                <strong>{card.value}</strong>
              </button>
            );
          })}
        </div>
        {selectedDate && (
          <button className="small-action ghost-action" type="button" onClick={() => setSelectedDate("")}>
            Showing {selectedDate} - clear
          </button>
        )}
        <button className="small-action" type="button" onClick={load} disabled={loading}>
          {loading ? <Loader2 className="spin" size={15} /> : <RefreshCcw size={15} />} Refresh
        </button>
      </div>
      <div className="planner-shell planner-shell-dashboard">
        <div className="planner-main-grid planner-main-grid-dashboard">
          <PlannerOverviewCard summary={data?.summary} onNavigate={onNavigate} />
          <TaskBoard
            tasks={dateFilteredTasks}
            summary={data?.summary}
            selectedTask={selectedTask}
            onSelect={(task) => setSelectedTaskId(task.id)}
            onCreate={() => { setEditingTask(null); setTaskDialogOpen(true); }}
            onComplete={(task) => refreshAfter(() => completeTask(task.id))}
            onReopen={(task) => refreshAfter(() => reopenTask(task.id))}
            filter={taskFilter}
            onFilterChange={setTaskFilter}
          />
          <RecruitmentCalendar
            events={events}
            tasks={tasks}
            meetings={meetings}
            timeline={timelineItems}
            selectedEvent={selectedEvent}
            selectedDate={selectedDate}
            eventTypeFilter={eventTypeFilter}
            onSelect={(event) => setSelectedEventId(event.id)}
            onSelectTask={(task) => setSelectedTaskId(task.id)}
            onSelectMeeting={(meeting) => setSelectedMeetingId(meeting.id)}
            onDateSelect={handleDateSelect}
            onCreate={() => { setEditingEvent(null); setEventDialogOpen(true); }}
            onFilterChange={setEventTypeFilter}
          />
          <PlannerActivityCard tasks={tasks} meetings={meetings} events={events} />
          <MeetingsPanel
            meetings={dateFilteredMeetings}
            selectedMeeting={selectedMeeting}
            onSelect={(meeting) => setSelectedMeetingId(meeting.id)}
            onCreate={() => { setScheduleSeed(null); setEditingMeeting(null); setMeetingDialogOpen(true); }}
            onCancel={(meeting) => refreshAfter(() => cancelMeeting(meeting.id))}
            onComplete={(meeting) => refreshAfter(() => completeMeeting(meeting.id))}
          />
          <HiringActivityTimeline items={dateFilteredTimeline} onNavigate={onNavigate} />
          <RecommendedInterviews
            items={data?.recommended_interviews || []}
            onNavigate={onNavigate}
            onSchedule={(item) => { setScheduleSeed(item); setMeetingDialogOpen(true); }}
          />
        </div>
        <div className="planner-detail-stack planner-detail-stack-dashboard">
          <TaskDetailDrawer
            task={selectedTask}
            onEdit={(task) => { setEditingTask(task); setTaskDialogOpen(true); }}
            onDelete={(task) => refreshAfter(() => deleteTask(task.id))}
            onComplete={(task) => refreshAfter(() => completeTask(task.id))}
            onReopen={(task) => refreshAfter(() => reopenTask(task.id))}
            onNavigate={onNavigate}
          />
          <CalendarEventDrawer event={selectedEvent} onEdit={(event) => { setEditingEvent(event); setEventDialogOpen(true); }} onNavigate={onNavigate} />
          <MeetingDetailDrawer meeting={selectedMeeting} onReschedule={(meeting) => { setEditingMeeting(meeting); setScheduleSeed(null); setMeetingDialogOpen(true); }} onNavigate={onNavigate} />
        </div>
      </div>
      {loading && <div className="planner-loading"><Loader2 className="spin" /> Loading planner data</div>}
      <section className="panel module-note">
        <div className="panel-heading">
          <div>
            <span>Planning control</span>
            <h2>Calendar and task movement</h2>
          </div>
          <StatusPill value={role || "Staff"} />
        </div>
        <p>This planner is fed by live requisitions, recruiter assignments, interviews, offers, pre-boarding tasks, and client follow-ups. Use it to set reminders, schedule meetings, and see which workflow records need attention on a specific date. Role scope controls what you can edit, but the calendar still shows the operational trail for work you own.</p>
      </section>
      <TaskFormDialog
        open={taskDialogOpen}
        task={editingTask}
        users={users}
        requisitions={requisitions}
        defaultDate={selectedDate}
        onClose={() => { setTaskDialogOpen(false); setEditingTask(null); }}
        onSubmit={submitTask}
      />
      <CalendarEventDialog
        open={eventDialogOpen}
        event={editingEvent}
        users={users}
        requisitions={requisitions}
        defaultDate={selectedDate}
        onClose={() => { setEventDialogOpen(false); setEditingEvent(null); }}
        onSubmit={submitEvent}
      />
      <MeetingSchedulerDialog
        open={meetingDialogOpen}
        meeting={editingMeeting}
        users={users}
        candidates={candidates}
        requisitions={requisitions}
        recommended={scheduleSeed ? [scheduleSeed] : (data?.recommended_interviews || [])}
        onClose={() => { setMeetingDialogOpen(false); setScheduleSeed(null); setEditingMeeting(null); }}
        onSubmit={submitMeeting}
      />
    </>
  );
}

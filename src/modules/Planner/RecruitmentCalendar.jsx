import { useEffect, useMemo, useState } from "react";
import { CalendarClock, ChevronDown, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import EmptyModule from "../../components/Common/EmptyModule.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";

function cx(...values) {
  return values.filter(Boolean).join(" ");
}

function toDayKey(value) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-");
}

function dayKeyToDate(value) {
  if (!value) return new Date();
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return new Date(value);
  return new Date(year, month - 1, day);
}

function monthLabel(value) {
  return new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }).format(value);
}

function shortWeekdayLabels() {
  const start = new Date(Date.UTC(2026, 0, 4));
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(start);
    day.setUTCDate(start.getUTCDate() + index);
    return new Intl.DateTimeFormat("en", { weekday: "short" }).format(day);
  });
}

function formatDayNumber(value) {
  return new Intl.DateTimeFormat("en", { day: "numeric" }).format(value);
}

function formatLongDate(value) {
  return new Intl.DateTimeFormat("en", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric"
  }).format(value);
}

function formatTime(value) {
  if (!value) return "All day";
  return new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" }).format(new Date(value));
}

function shortDate(value) {
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(value);
}

function sourceLabel(sourceType) {
  if (sourceType === "task") return "Planner task";
  if (sourceType === "interview") return "Interview";
  if (sourceType === "requisition_target") return "Requisition target";
  if (sourceType === "offer_expiry") return "Offer expiry";
  if (sourceType === "preboarding") return "Pre-boarding";
  if (sourceType === "meeting") return "Meeting";
  if (sourceType === "agency_sla") return "Agency SLA";
  if (sourceType === "manual") return "Manual";
  return "Workflow";
}

function monthMatrix(cursorDate) {
  const firstOfMonth = new Date(cursorDate.getFullYear(), cursorDate.getMonth(), 1);
  const lastOfMonth = new Date(cursorDate.getFullYear(), cursorDate.getMonth() + 1, 0);
  const leadingEmptyCells = firstOfMonth.getDay();
  const daysInMonth = lastOfMonth.getDate();
  const trailingEmptyCells = (7 - ((leadingEmptyCells + daysInMonth) % 7)) % 7;
  return [
    ...Array.from({ length: leadingEmptyCells }, (_, index) => ({
      key: `leading-empty-${index}`,
      empty: true
    })),
    ...Array.from({ length: daysInMonth }, (_, index) => {
      const day = new Date(firstOfMonth);
      day.setDate(index + 1);
      return {
        key: day.toISOString(),
        empty: false,
        day
      };
    }),
    ...Array.from({ length: trailingEmptyCells }, (_, index) => ({
      key: `trailing-empty-${index}`,
      empty: true
    }))
  ];
}

function availableMonths(cursor) {
  return Array.from({ length: 12 }, (_, index) => {
    const value = new Date(cursor.getFullYear(), index, 1);
    return {
      key: `${value.getFullYear()}-${String(index + 1).padStart(2, "0")}`,
      label: new Intl.DateTimeFormat("en", { month: "long" }).format(value),
      month: index
    };
  });
}

function buildDaySummary(tasks, meetings, events, timeline) {
  const summary = new Map();
  function ensure(dayKey) {
    if (!summary.has(dayKey)) {
      summary.set(dayKey, { tasks: [], meetings: [], events: [], logs: [] });
    }
    return summary.get(dayKey);
  }
  tasks.forEach((task) => {
    const key = toDayKey(task.due_at);
    if (!key) return;
    ensure(key).tasks.push(task);
  });
  meetings.forEach((meeting) => {
    const key = toDayKey(meeting.start_at);
    if (!key) return;
    ensure(key).meetings.push(meeting);
  });
  events.forEach((event) => {
    const key = toDayKey(event.start_at);
    if (!key) return;
    ensure(key).events.push(event);
  });
  timeline.forEach((item) => {
    const key = toDayKey(item.occurred_at);
    if (!key) return;
    ensure(key).logs.push(item);
  });
  return summary;
}

function buildAgenda(dayBucket) {
  return [
    ...(dayBucket?.meetings || []).map((meeting) => ({
      key: `meeting-${meeting.id}`,
      type: "Meeting",
      title: meeting.title,
      meta: meeting.candidate_name || meeting.req_code || meeting.meeting_type,
      status: meeting.status,
      time: `${formatTime(meeting.start_at)}-${formatTime(meeting.end_at)}`,
      actionType: "meeting",
      payload: meeting
    })),
    ...(dayBucket?.events || []).map((event) => ({
      key: `event-${event.id}`,
      type: "Event",
      title: event.title,
      meta: event.description || event.location || event.event_type,
      status: event.status,
      time: event.all_day ? "All day" : `${formatTime(event.start_at)}-${formatTime(event.end_at)}`,
      actionType: "event",
      payload: event
    })),
    ...(dayBucket?.tasks || []).map((task) => ({
      key: `task-${task.id}`,
      type: "Task",
      title: task.title,
      meta: task.assigned_to || task.related_entity_type || "Planner task",
      status: task.status,
      time: task.due_at ? `Due ${formatTime(task.due_at)}` : "Open",
      actionType: "task",
      payload: task
    }))
  ].sort((left, right) => String(left.time).localeCompare(String(right.time)));
}

export default function RecruitmentCalendar({
  events = [],
  tasks = [],
  meetings = [],
  timeline = [],
  selectedEvent,
  selectedDate,
  eventTypeFilter = "All",
  onSelect,
  onSelectTask,
  onSelectMeeting,
  onDateSelect,
  onCreate,
  onFilterChange
}) {
  const todayKey = toDayKey(new Date());
  const initialAnchor = events[0]?.start_at || meetings[0]?.start_at || tasks[0]?.due_at || new Date().toISOString();
  const [selectedDayKey, setSelectedDayKey] = useState(selectedDate || todayKey);
  const [dayDialogOpen, setDayDialogOpen] = useState(false);
  const [cursor, setCursor] = useState(() => {
    const seed = new Date(initialAnchor);
    return Number.isNaN(seed.getTime()) ? new Date() : new Date(seed.getFullYear(), seed.getMonth(), 1);
  });

  const daySummary = useMemo(() => buildDaySummary(tasks, meetings, events, timeline), [tasks, meetings, events, timeline]);
  const selectedDayDate = dayKeyToDate(selectedDayKey || todayKey);

  useEffect(() => {
    if (selectedDate && selectedDate !== selectedDayKey) setSelectedDayKey(selectedDate);
  }, [selectedDate, selectedDayKey]);

  useEffect(() => {
    if (!selectedDayKey) return;
    const selected = dayKeyToDate(selectedDayKey);
    if (Number.isNaN(selected.getTime())) return;
    setCursor((current) => (
      current.getMonth() === selected.getMonth() && current.getFullYear() === selected.getFullYear()
        ? current
        : new Date(selected.getFullYear(), selected.getMonth(), 1)
    ));
  }, [selectedDayKey]);

  const gridDays = monthMatrix(cursor);
  const selectedBucket = daySummary.get(selectedDayKey) || { tasks: [], meetings: [], events: [], logs: [] };
  const agenda = buildAgenda(selectedBucket);
  const logs = [...(selectedBucket.logs || [])]
    .sort((left, right) => new Date(right.occurred_at) - new Date(left.occurred_at))
    .slice(0, 8);
  const monthOptions = availableMonths(cursor);
  const selectedDateLabel = formatLongDate(selectedDayDate);
  const previewAgenda = agenda.slice(0, 4);
  const previewLogs = logs.slice(0, 3);
  const activeMonthOption = monthOptions.find((option) => option.month === cursor.getMonth());
  const bookmarkTypes = useMemo(() => {
    const counts = new Map();
    events.filter((event) => event.source_type !== "manual").forEach((event) => {
      counts.set(event.event_type, (counts.get(event.event_type) || 0) + 1);
    });
    return [{ event_type: "All", count: events.length }, ...[...counts.entries()].map(([event_type, count]) => ({ event_type, count }))];
  }, [events]);
  const selectedBookmarks = selectedBucket.events.filter((event) => event.source_type !== "manual");
  const previewBookmarks = selectedBookmarks.slice(0, 4);
  const showInlineDayDetails = false;

  function moveCursor(deltaMonths) {
    setCursor((current) => new Date(current.getFullYear(), current.getMonth() + deltaMonths, 1));
  }

  function setCursorMonth(month) {
    setCursor((current) => new Date(current.getFullYear(), Number(month), 1));
  }

  function selectDay(day) {
    const key = toDayKey(day);
    const bucket = daySummary.get(key);
    setSelectedDayKey(key);
    setDayDialogOpen(true);
    if (bucket?.events?.[0]) onSelect?.(bucket.events[0]);
    else if (bucket?.meetings?.[0]) onSelectMeeting?.(bucket.meetings[0]);
    else if (bucket?.tasks?.[0]) onSelectTask?.(bucket.tasks[0]);
  }

  function handleAgendaClick(item) {
    if (item.actionType === "event") onSelect?.(item.payload);
    if (item.actionType === "task") onSelectTask?.(item.payload);
    if (item.actionType === "meeting") onSelectMeeting?.(item.payload);
  }

  const hasContent = true;

  return (
    <section className="panel planner-card planner-calendar planner-calendar-dashboard">
      <div className="panel-heading planner-calendar-heading">
        <div>
          <span>Planning calendar</span>
          <h2>Calendar</h2>
        </div>
        <div className="planner-calendar-toolbar">
          <button className="planner-calendar-arrow" type="button" aria-label="Previous month" onClick={() => moveCursor(-1)}>
            <ChevronLeft size={16} />
          </button>
          <label className="planner-calendar-month-picker">
            <CalendarClock size={15} />
            <span className="planner-calendar-month-label">{activeMonthOption?.label || monthLabel(cursor)}</span>
            <ChevronDown size={14} className="planner-calendar-month-caret" />
            <select
              className="planner-calendar-month-native"
              value={cursor.getMonth()}
              onChange={(event) => setCursorMonth(event.target.value)}
              aria-label="Select month"
            >
              {monthOptions.map((option) => (
                <option key={option.key} value={option.month}>{option.label}</option>
              ))}
            </select>
          </label>
          <button className="planner-calendar-arrow" type="button" aria-label="Next month" onClick={() => moveCursor(1)}>
            <ChevronRight size={16} />
          </button>
          <label className="planner-calendar-filter-select">
            <span>Bookmark type</span>
            <select value={eventTypeFilter} onChange={(event) => onFilterChange?.(event.target.value)} aria-label="Filter calendar bookmarks">
              {bookmarkTypes.map((item) => (
                <option key={item.event_type} value={item.event_type}>{item.event_type} ({item.count})</option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {!hasContent ? (
        <EmptyModule icon={CalendarClock} title="No calendar events" copy="Events, meetings, tasks, and workflow logs will appear here as the recruitment planner becomes active." />
      ) : (
        <div className="planner-calendar-shell planner-calendar-shell-dashboard">
          <div className="planner-calendar-board planner-calendar-board-dashboard">
            <div className="planner-calendar-topbar">
              <div className="planner-calendar-nav">
                <strong>{monthLabel(cursor)}</strong>
              </div>
              <div className="planner-calendar-top-actions">
                <button className="planner-calendar-today" type="button" onClick={() => selectDay(new Date())}>Today</button>
                <button className="planner-calendar-add" type="button" onClick={onCreate}><Plus size={14} /> Add</button>
              </div>
            </div>
            <div className="planner-calendar-weekdays planner-calendar-dashboard-weekdays" aria-hidden="true">
              {shortWeekdayLabels().map((label) => <span key={label}>{label}</span>)}
            </div>
            <div className="planner-calendar-orb-grid">
              {gridDays.map((cell) => {
                if (cell.empty) {
                  return <span key={cell.key} className="planner-calendar-orb planner-calendar-orb-spacer" aria-hidden="true" />;
                }
                const { day } = cell;
                const dayKey = toDayKey(day);
                const bucket = daySummary.get(dayKey) || { tasks: [], meetings: [], events: [], logs: [] };
                const isSelected = dayKey === selectedDayKey;
                const isToday = dayKey === todayKey;
                const total = bucket.tasks.length + bucket.meetings.length + bucket.events.length;
                const accent =
                  bucket.meetings.length > 0 ? "meeting"
                    : bucket.events.length > 0 ? "event"
                      : bucket.tasks.length > 0 ? "task"
                        : "";
                return (
                  <button
                    key={dayKey}
                    className={cx(
                      "planner-calendar-orb",
                      isSelected && "selected",
                      isToday && "today",
                      accent
                    )}
                    type="button"
                    onClick={() => selectDay(day)}
                    aria-label={`${formatLongDate(day)} with ${total} planned items`}
                  >
                    <span className="planner-calendar-orb-core">{formatDayNumber(day)}</span>
                    {(bucket.logs.length || total) ? (
                      <span className="planner-calendar-orb-meta">
                        {bucket.logs.length ? <i className="log" /> : null}
                        {total ? <small>{total}</small> : null}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          {showInlineDayDetails ? (
          <aside className="planner-calendar-side planner-calendar-focus-panel">
            <div className="planner-calendar-side-header planner-calendar-focus-header">
              <div>
                <span>Selected day</span>
                <h3>{selectedDateLabel}</h3>
              </div>
              <StatusPill value={`${agenda.length} planned`} />
            </div>

            <div className="planner-calendar-side-grid planner-calendar-focus-stats">
              <div className="planner-calendar-stat">
                <span>Tasks</span>
                <strong>{selectedBucket.tasks.length}</strong>
              </div>
              <div className="planner-calendar-stat">
                <span>Meetings</span>
                <strong>{selectedBucket.meetings.length}</strong>
              </div>
              <div className="planner-calendar-stat">
                <span>Events</span>
                <strong>{selectedBucket.events.length}</strong>
              </div>
              <div className="planner-calendar-stat">
                <span>Logs</span>
                <strong>{selectedBucket.logs.length}</strong>
              </div>
            </div>

            <section className="planner-calendar-section">
              <div className="mini-heading">
                <h3>Workflow bookmarks</h3>
                <span>{previewBookmarks.length} shown</span>
              </div>
              {!previewBookmarks.length ? (
                <p className="muted-copy">Requisition targets, interviews, offers, pre-boarding tasks, and other workflow checkpoints will surface here when they fall on this date.</p>
              ) : (
                <div className="planner-calendar-bookmark-list">
                  {previewBookmarks.map((event) => (
                    <button className="planner-calendar-bookmark-row" type="button" key={event.id} onClick={() => onSelect?.(event)}>
                      <span className="planner-calendar-bookmark-dot" />
                      <span className="planner-row-main">
                        <strong>{event.title}</strong>
                        <small>{sourceLabel(event.source_type)} - {event.description || event.location || event.event_type}</small>
                      </span>
                      <StatusPill value={event.status} />
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section className="planner-calendar-section">
              <div className="mini-heading">
                <h3>Day plan</h3>
                <span>{previewAgenda.length} shown</span>
              </div>
              {!previewAgenda.length ? (
                <p className="muted-copy">No planned tasks, meetings, or events on this date.</p>
              ) : (
                <div className="planner-calendar-agenda-list planner-calendar-agenda-list-compact">
                  {previewAgenda.map((item) => (
                    <button className="planner-calendar-agenda-row" type="button" key={item.key} onClick={() => handleAgendaClick(item)}>
                      <span className="planner-calendar-agenda-time">{item.time}</span>
                      <span className="planner-row-main">
                        <strong>{item.title}</strong>
                        <small>{item.meta}</small>
                      </span>
                      <span className="planner-row-meta">
                        <StatusPill value={item.type} />
                        <StatusPill value={item.status} />
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section className="planner-calendar-section">
              <div className="mini-heading">
                <h3>Logs</h3>
                <span>{previewLogs.length} recent</span>
              </div>
              {!previewLogs.length ? (
                <p className="muted-copy">No workflow activity was logged on this date.</p>
              ) : (
                <div className="planner-calendar-log-list planner-calendar-log-list-compact">
                  {previewLogs.map((item) => (
                    <div className="planner-calendar-log-row" key={item.id}>
                      <span className="timeline-dot" />
                      <div className="planner-row-main">
                        <strong>{item.label}</strong>
                        <small>{formatTime(item.occurred_at)} - {item.description || item.actor || item.entity_type}</small>
                      </div>
                      <StatusPill value={item.status} />
                    </div>
                  ))}
                </div>
              )}
            </section>

            <div className="planner-calendar-focus-actions">
              <button className="small-action" type="button" onClick={onCreate}><Plus size={15} /> Add event</button>
              {selectedEvent ? (
                <div className="planner-calendar-selected-card">
                  <strong>{selectedEvent.title}</strong>
                  <small>{selectedEvent.description || selectedEvent.location || shortDate(new Date(selectedEvent.start_at || selectedDayDate))}</small>
                </div>
              ) : null}
            </div>
          </aside>
          ) : null}
        </div>
      )}
      {dayDialogOpen ? (
        <div className="modal-backdrop" role="presentation">
          <section className="modal planner-day-dialog" role="dialog" aria-modal="true" aria-labelledby="planner-day-dialog-title">
            <div className="modal-heading">
              <div>
                <span>Selected day</span>
                <h2 id="planner-day-dialog-title">{selectedDateLabel}</h2>
              </div>
              <button type="button" onClick={() => setDayDialogOpen(false)} aria-label="Close selected day details">Close</button>
            </div>

            <div className="planner-day-dialog-stats">
              <div className="planner-calendar-stat">
                <span>Tasks</span>
                <strong>{selectedBucket.tasks.length}</strong>
              </div>
              <div className="planner-calendar-stat">
                <span>Meetings</span>
                <strong>{selectedBucket.meetings.length}</strong>
              </div>
              <div className="planner-calendar-stat">
                <span>Events</span>
                <strong>{selectedBucket.events.length}</strong>
              </div>
              <div className="planner-calendar-stat">
                <span>Logs</span>
                <strong>{selectedBucket.logs.length}</strong>
              </div>
            </div>

            <section className="planner-calendar-section">
              <div className="mini-heading">
                <h3>Workflow bookmarks</h3>
                <span>{previewBookmarks.length} shown</span>
              </div>
              {!previewBookmarks.length ? (
                <p className="muted-copy">No workflow bookmarks were found on this date.</p>
              ) : (
                <div className="planner-calendar-bookmark-list">
                  {previewBookmarks.map((event) => (
                    <button
                      className="planner-calendar-bookmark-row"
                      type="button"
                      key={event.id}
                      onClick={() => {
                        onSelect?.(event);
                        setDayDialogOpen(false);
                      }}
                    >
                      <span className="planner-calendar-bookmark-dot" />
                      <span className="planner-row-main">
                        <strong>{event.title}</strong>
                        <small>{sourceLabel(event.source_type)} - {event.description || event.location || event.event_type}</small>
                      </span>
                      <StatusPill value={event.status} />
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section className="planner-calendar-section">
              <div className="mini-heading">
                <h3>Day plan</h3>
                <span>{agenda.length} total</span>
              </div>
              {!agenda.length ? (
                <p className="muted-copy">No planned tasks, meetings, or events on this date.</p>
              ) : (
                <div className="planner-calendar-agenda-list">
                  {agenda.map((item) => (
                    <button
                      className="planner-calendar-agenda-row"
                      type="button"
                      key={item.key}
                      onClick={() => {
                        handleAgendaClick(item);
                        setDayDialogOpen(false);
                      }}
                    >
                      <span className="planner-calendar-agenda-time">{item.time}</span>
                      <span className="planner-row-main">
                        <strong>{item.title}</strong>
                        <small>{item.meta}</small>
                      </span>
                      <span className="planner-row-meta">
                        <StatusPill value={item.type} />
                        <StatusPill value={item.status} />
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section className="planner-calendar-section">
              <div className="mini-heading">
                <h3>Activity logs</h3>
                <span>{logs.length} total</span>
              </div>
              {!logs.length ? (
                <p className="muted-copy">No workflow activity was logged on this date.</p>
              ) : (
                <div className="planner-calendar-log-list">
                  {logs.map((item) => (
                    <div className="planner-calendar-log-row" key={item.id}>
                      <span className="timeline-dot" />
                      <div className="planner-row-main">
                        <strong>{item.label}</strong>
                        <small>{formatTime(item.occurred_at)} - {item.description || item.actor || item.entity_type}</small>
                      </div>
                      <StatusPill value={item.status} />
                    </div>
                  ))}
                </div>
              )}
            </section>
          </section>
        </div>
      ) : null}
    </section>
  );
}

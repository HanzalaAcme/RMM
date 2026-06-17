import { BrainCircuit, CalendarPlus } from "lucide-react";
import EmptyModule from "../../components/Common/EmptyModule.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";

export default function RecommendedInterviews({ items = [], onSchedule, onNavigate }) {
  return (
    <section className="panel planner-card planner-recommendations">
      <div className="panel-heading">
        <div>
          <span>Interview queue</span>
          <h2>Recommended interviews</h2>
        </div>
        <StatusPill value={`${items.length} candidates`} />
      </div>
      {items.length === 0 ? (
        <EmptyModule icon={BrainCircuit} title="No interview recommendations" copy="Run the interview priority planner or move candidates into screening to create scheduling recommendations." />
      ) : (
        <div className="planner-scroll-list compact">
          {items.map((item) => (
            <div className="planner-recommendation-row" key={item.application_id}>
              <button type="button" onClick={() => onNavigate(item.route)} className="record-link">
                {item.candidate_name}
                <span>{item.req_code} - {item.requisition_title}</span>
              </button>
              <div className="planner-row-meta">
                <StatusPill value={item.priority_category} />
                <strong>{item.priority_score}/100</strong>
              </div>
              <button className="small-action" type="button" onClick={() => onSchedule(item)}><CalendarPlus size={15} /> Schedule</button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

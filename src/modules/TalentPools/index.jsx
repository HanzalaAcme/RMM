import { useState } from "react";
import { Database, Send, ShieldCheck, Sparkles, Users } from "lucide-react";
import EmptyModule from "../../components/Common/EmptyModule.jsx";
import ModuleHeader from "../../components/Common/ModuleHeader.jsx";
import OperationalRecordPanel from "../../components/Common/OperationalRecordPanel.jsx";
import StatusPill from "../../components/Common/StatusPill.jsx";

function cx(...values) {
  return values.filter(Boolean).join(" ");
}

function formatDate(value) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}

function TalentPoolsOverview({ pools = [], suggestions = [], onGenerate }) {
  const totalMembers = pools.reduce((sum, pool) => sum + Number(pool.member_count || 0), 0);
  const liveCampaigns = pools.reduce((sum, pool) => sum + (pool.campaigns || []).filter((campaign) => campaign.status !== "Completed").length, 0);
  const strongestSuggestion = suggestions[0];
  return (
    <section className="panel talent-pool-overview">
      <div className="panel-heading">
        <div>
          <span>Talent CRM overview</span>
          <h2>How talent pools work</h2>
        </div>
        <StatusPill value={`${totalMembers} members`} />
      </div>
      <div className="talent-pool-brief">
        <p>
          Talent Pools are the recruitment CRM layer for ACME Global Hub. They group real candidates by skills, role families, location interest, consent state, and campaign readiness so recruiters can rediscover strong profiles without reopening the entire hiring funnel from the beginning.
        </p>
        <p>
          HR teams use this module to build warm candidate communities, plan outreach campaigns, compare source quality, and maintain consent-safe communication lists. The module is intentionally separate from active applications: a person can stay in a pool for future demand even after a specific application is closed, hired, rejected, or placed on hold.
        </p>
        <p>
          To use it, select a pool, review the member volume and campaign history on the right, then refresh or generate skill-based segments from the suggested actions. Protected attributes are not used for targeting, and every outreach campaign should be checked for consent before messages are sent.
        </p>
      </div>
      <div className="talent-pool-use-grid">
        <button type="button" className="talent-pool-use-card active">
          <Users size={18} />
          <span>Rediscover talent</span>
          <strong>{totalMembers}</strong>
          <small>Profiles available for future demand and talent community campaigns.</small>
        </button>
        <button type="button" className="talent-pool-use-card">
          <Send size={18} />
          <span>Plan campaigns</span>
          <strong>{liveCampaigns}</strong>
          <small>Active outreach tracks across email, recruiter touchpoints, and agency follow-up.</small>
        </button>
        <button type="button" className="talent-pool-use-card">
          <ShieldCheck size={18} />
          <span>Respect consent</span>
          <strong>Guarded</strong>
          <small>Consent and protected fields remain outside AI ranking and campaign targeting.</small>
        </button>
        <button
          type="button"
          className="talent-pool-use-card action"
          disabled={!strongestSuggestion}
          onClick={() => strongestSuggestion && onGenerate(strongestSuggestion.skill)}
        >
          <Sparkles size={18} />
          <span>Generate segment</span>
          <strong>{strongestSuggestion?.skill || "Waiting"}</strong>
          <small>{strongestSuggestion ? `${strongestSuggestion.count} matching candidates are ready to segment.` : "Suggestions appear after applications or CVs are available."}</small>
        </button>
      </div>
    </section>
  );
}

export default function TalentPoolsModule({ data, loading, search, onGenerate, onNavigate }) {
  const [selectedPoolId, setSelectedPoolId] = useState(null);
  const pools = (data?.pools || []).filter((pool) => {
    const haystack = `${pool.name} ${pool.description} ${pool.tags.join(" ")}`.toLowerCase();
    return haystack.includes(search.toLowerCase());
  });
  const selectedPool = pools.find((pool) => pool.id === selectedPoolId) || pools[0] || null;
  return (
    <>
      <ModuleHeader
        eyebrow="Candidate CRM"
        title="Talent Pools"
        description="Segment warm candidates, plan campaigns, respect consent, and build reusable talent communities from real candidate data."
      />
      <TalentPoolsOverview pools={pools} suggestions={data?.suggested_segments || []} onGenerate={onGenerate} />
      <div className="candidate-workspace">
      <section className="panel">
        <div className="panel-heading">
          <div>
            <span>Segments</span>
            <h2>Talent pools and campaigns</h2>
          </div>
          <StatusPill value={loading ? "Pending" : `${pools.length} pools`} />
        </div>
        {pools.length === 0 ? (
          <EmptyModule
            icon={Database}
            title="No talent pools yet"
            copy="Create pools once real candidates exist. The system can suggest segments from skill density without using protected attributes."
          />
        ) : (
          <div className="pool-grid">
            {pools.map((pool) => (
              <article className={cx("pool-card", selectedPool?.id === pool.id && "selected")} key={pool.id} onClick={() => setSelectedPoolId(pool.id)}>
                <button className="record-link" type="button" onClick={(event) => { event.stopPropagation(); onNavigate(`/app/talent-pools/${pool.id}`); }}>{pool.name}</button>
                <p>{pool.description}</p>
                <div className="tag-row">{pool.tags.map((tag) => <em key={tag}>{tag}</em>)}</div>
                <span>{pool.member_count} members - {pool.campaigns.length} campaigns</span>
              </article>
            ))}
          </div>
        )}
      </section>
      {selectedPool && (
        <OperationalRecordPanel
          title={selectedPool.name}
          subtitle={selectedPool.description}
          status={selectedPool.status}
          metrics={[
            { label: "Members", value: selectedPool.member_count },
            { label: "Campaigns", value: selectedPool.campaigns?.length || 0 },
            { label: "Created", value: formatDate(selectedPool.created_at) },
            { label: "Updated", value: formatDate(selectedPool.updated_at) }
          ]}
          sections={[
            { title: "Tags", tags: selectedPool.tags || [] },
            { title: "Campaigns", rows: (selectedPool.campaigns || []).slice(0, 5).map((campaign) => ({ label: campaign.campaign_name, value: `${campaign.channel} - ${campaign.status}` })) },
            { title: "CRM guidance", copy: "Use this segment for consent-safe outreach and rediscovery. Keep protected attributes excluded from campaign targeting." }
          ]}
          actions={(selectedPool.tags || []).slice(0, 1).map((tag) => ({ label: `Refresh ${tag} pool`, onClick: () => onGenerate(tag) }))}
        />
      )}
      </div>
      <section className="panel module-note">
        <div className="panel-heading">
          <div>
            <span>AI segment builder</span>
            <h2>Suggested segments</h2>
          </div>
          {data?.last_action && <StatusPill value={`${data.last_action.members} members`} />}
        </div>
        <p>{data?.suggested_segments?.length ? `The system is reading candidate skills and recent applications to suggest reusable sourcing pools: ${data.suggested_segments.map((segment) => `${segment.skill} (${segment.count})`).join(", ")}. Generate a pool when you want recruiters to rediscover warm profiles for a real demand.` : "Once candidates and applications exist, this panel will surface skill clusters that can become consent-safe sourcing pools for future requisitions."}</p>
        <div className="segment-actions">
          {(data?.suggested_segments || []).slice(0, 4).map((segment) => (
            <button className="small-action" type="button" key={segment.skill} onClick={() => onGenerate(segment.skill)}>
              Generate {segment.skill} pool
            </button>
          ))}
        </div>
      </section>
    </>
  );
}


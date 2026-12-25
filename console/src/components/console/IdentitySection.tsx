import { useState } from 'react';
import {
  type LinkCodeEntry,
  type OrganizationRecord,
  type Role,
  opCreateLinkCode,
  opCreateOrganization,
  opRedeemLinkCode,
  opRegisterUser,
} from '../../runtime/protocol28Store';
import { DEMO_PERSONAS } from '../../runtime/sampleData';
import type { SectionProps } from './section';

const ROLES: ReadonlyArray<{ role: Role; label: string }> = [
  { role: 'developer', label: 'Developer' },
  { role: 'viewer', label: 'Viewer' },
  { role: 'owner', label: 'Owner' },
];

export function IdentitySection(props: SectionProps) {
  const { state, persona } = props;
  const teams = Object.values(state.organizations).filter((org) => roleIn(org, persona.principal) !== undefined);
  return (
    <div className="stack-lg">
      <ProfilePanel {...props} />
      <div className="grid-2 align-start">
        <section className="sheet sheet-pad stack-md" aria-labelledby="teams-title">
          <h2 id="teams-title" className="panel-title">
            Your teams
          </h2>
          {teams.length === 0 && <p className="empty-note">You are not in a team yet.</p>}
          {teams.map((team) => (
            <TeamCard key={team.id} {...props} team={team} />
          ))}
        </section>
        <div className="stack-lg">
          <JoinForm {...props} />
          <CreateTeamForm {...props} />
        </div>
      </div>
    </div>
  );
}

function ProfilePanel({ state, persona, run }: SectionProps) {
  const isRegistered = persona.principal in state.users;
  return (
    <section className="sheet sheet-pad row-between" aria-labelledby="profile-title">
      <div>
        <h2 id="profile-title" className="panel-title">
          {persona.label}
        </h2>
        <p className="field-hint">
          Account number <code>{persona.principal}</code>
        </p>
      </div>
      {isRegistered ? (
        <span className="badge badge-emerald">registered</span>
      ) : (
        <button
          id="btn-register-principal"
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => run(opRegisterUser(state, persona), () => `${persona.label} is registered.`)}
        >
          Register
        </button>
      )}
    </section>
  );
}

type TeamProps = SectionProps & { team: OrganizationRecord };

function TeamCard(props: TeamProps) {
  const { team, persona } = props;
  return (
    <div className="recessed stack-sm">
      <h3>{team.name}</h3>
      <ul className="plain-list">
        {team.members.map((member) => (
          <li key={member.principal} className="row-between">
            {nameOf(member.principal)} <span className="badge badge-neutral">{member.role}</span>
          </li>
        ))}
      </ul>
      {roleIn(team, persona.principal) === 'owner' && <Invites {...props} />}
    </div>
  );
}

function Invites({ state, persona, run, team }: TeamProps) {
  const [role, setRole] = useState<Role>('developer');
  const waiting = Object.values(state.linkCodes).filter((code) => code.orgId === team.id && code.expiresAt > Date.now());
  const invite = () =>
    run(opCreateLinkCode(state, persona, team.id, role), () => 'Invite code created. It works once, for 10 minutes.');
  return (
    <>
      <div className="inline-form">
        <label className="field">
          <span className="field-label">Invite someone as</span>
          <select className="select" value={role} onChange={(event) => setRole(event.target.value as Role)}>
            {ROLES.map((option) => (
              <option key={option.role} value={option.role}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn btn-primary" onClick={invite}>
          Create invite code
        </button>
      </div>
      <WaitingCodes codes={waiting} />
    </>
  );
}

function WaitingCodes({ codes }: { codes: LinkCodeEntry[] }) {
  if (codes.length === 0) return null;
  return (
    <div className="callout callout-emerald">
      <div className="stack-sm">
        <p>Copy a code, choose another person under “Signed in as”, and join with it.</p>
        <ul className="plain-list">
          {codes.map(({ code, role, expiresAt }) => (
            <li key={code}>
              <code data-testid="invite-code" className="select-all">
                {code}
              </code>{' '}
              <span className="cell-note">
                {role}, until {new Date(expiresAt).toLocaleTimeString([], { timeStyle: 'short' })}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function JoinForm({ state, persona, run }: SectionProps) {
  const [code, setCode] = useState('');
  function join(event: React.FormEvent) {
    event.preventDefault();
    if (run(opRedeemLinkCode(state, persona, code), ({ org }) => `Joined ${org.name}.`)) setCode('');
  }
  return (
    <form onSubmit={join} className="sheet sheet-pad stack-sm">
      <h2 className="panel-title">Join a team</h2>
      <label htmlFor="input-redeem-code" className="field-label">
        Invite code
      </label>
      <div className="inline-form">
        <input
          id="input-redeem-code"
          className="input mono"
          placeholder="lmn_…"
          autoComplete="off"
          value={code}
          onChange={(event) => setCode(event.target.value)}
        />
        <button type="submit" className="btn btn-primary">
          Join
        </button>
      </div>
    </form>
  );
}

function CreateTeamForm({ state, persona, run }: SectionProps) {
  const [name, setName] = useState('');
  function create(event: React.FormEvent) {
    event.preventDefault();
    if (run(opCreateOrganization(state, persona, name), ({ org }) => `${org.name} is ready.`)) setName('');
  }
  return (
    <form onSubmit={create} className="sheet sheet-pad stack-sm">
      <h2 className="panel-title">Start a team</h2>
      <label htmlFor="input-org-name" className="field-label">
        Team name
      </label>
      <div className="inline-form">
        <input id="input-org-name" className="input" value={name} onChange={(event) => setName(event.target.value)} />
        <button type="submit" className="btn btn-secondary">
          Create team
        </button>
      </div>
    </form>
  );
}

function roleIn(org: OrganizationRecord, principal: string): Role | undefined {
  return org.members.find((member) => member.principal === principal)?.role;
}

function nameOf(principal: string): string {
  return DEMO_PERSONAS.find((person) => person.principal === principal)?.label ?? principal;
}

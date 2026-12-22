export type Role = 'paraplanner' | 'advisor'
export type Person = { id: string; name: string; role: Role }
export type Member = { id: string; first: string; last: string; born: string; email: string }
export type Household = {
  id: string; name: string; filing: 'single' | 'joint'; members: Member[]
  stage: 'prospect' | 'client'; address: string; bankLast4: string
  recordingConsent: boolean; charitable: boolean
  documents: { id: string; name: string; required: boolean; received: boolean }[]
  accountsWanted?: NewAccount[]
  touches: { id: string; date: string; kind: string; summary: string }[]
  forms: { id: string; name: string; status: string }[]
}
export type Task = { id: string; householdId: string; title: string; due: string; internal: boolean; done: boolean }
export type Meeting = { id: string; householdId: string; date: string; time: string; kind: string; held: boolean }
export type NewAccount = { name: string; type: Account['type']; owner: string }
export type Account = {
  id: string; name: string; last4: string; type: 'taxable' | 'ira' | 'roth'; owner: string
  equity: number; fixed: number; cash: number; priorYearEnd?: number; distributedThisYear?: number
}
export type Movement = { id: string; date: string; amount: number; memo: string }
export type Plan = {
  updated: string; portfolioValue: number; targetEquity: number; goals: string[]
  ageNow: number; retireAge: number; endAge: number
  annualSaving: number; annualSpending: number; annualIncome: number
}
export type PlanField = 'portfolioValue' | 'annualSaving' | 'annualSpending' | 'retireAge'
export type PlanChange = { field: PlanField; from: number; to: number }

/** What a client asked for, as it reached the firm. */
export type Ask =
  | { type: 'address'; address: string }
  | { type: 'beneficiary'; accountId: string; people: { name: string; share: number }[] }
  | { type: 'rmd'; accountId: string; bankLast4: string }
  | { type: 'qcd'; accountId: string; payee: string }
  | { type: 'move'; accountId: string; amount: number; bankLast4: string }
export type Request = {
  id: string; householdId: string; received: string; channel: 'email' | 'phone' | 'portal' | 'meeting'
  ask: Ask; calledBack: boolean; done: boolean
}
/** A filled form, ready for the custodian. */
export type Form =
  | { type: 'address'; address: string }
  | { type: 'beneficiary'; accountId: string; people: { name: string; share: number }[] }
  | { type: 'distribution'; reason: 'rmd' | 'qcd' | 'move'; accountId: string; amount: number; to: string }
  | { type: 'open'; accounts: NewAccount[] }

export type NoteItem = { id: string; line: string; client: string } & (
  | { type: 'plan'; field: PlanField; to: number }
  | { type: 'request'; ask: Ask }
  | { type: 'task'; title: string; due: string }
  | { type: 'private' }
)
export type Notes = { lines: { id: string; who: string; text: string }[]; items: NoteItem[] }
export type Projection = { asOf: string; ordinaryTaxableIncome: number }
export type TaxRules = {
  brackets: Record<'single' | 'joint', [rate: number, from: number][]>
  rmdStartAge: number
  uniformLifetime: Record<string, number>
}
export type Firm = {
  today: string; firm: string; people: Person[]; households: Household[]; tasks: Task[]; meetings: Meeting[]
  requests: Request[]; notes: Record<string, Notes>
  custodian: Record<string, { accounts: Account[]; movements: Movement[] }>
  plans: Record<string, Plan>; tax: Record<string, Projection>
}

/**
 * Where a number came from: a tool call, then a path into its result. `#id` picks a list item by id.
 * `changes` is only for `planning.run`: the plan edits to try.
 */
export type Source = { tool: string; id: string; path: string; changes?: PlanChange[] }
export type Unit = 'usd' | 'pct' | 'plain'
export type Op = 'sum' | 'subtract' | 'divide' | 'percent'
export type Figure =
  | { unit: Unit; value: number; source: Source }
  | { unit: Unit; value: number; op: Op; inputs: Figure[] }

export type Claim = {
  id: string
  agent: string
  section: 'Snapshot' | 'What changed' | 'Talk about' | 'Fix first' | 'Request' | 'Plan update'
  text: string
  /** One short line for the home screen. The tester checks its numbers too. */
  short?: string
  figures: Figure[]
  sources: Source[]
  /** Words a client could read. The letter uses these. */
  client?: string
  internal?: boolean
}

/** What happens after both sign-offs. The person signs this list along with the words. */
export type Action =
  | { do: 'custodian'; form: Form }
  | { do: 'plan'; changes: PlanChange[] }
  | { do: 'notetaker'; meetingId: string }
  | { do: 'vault' }
  | { do: 'request'; ask: Ask }
  | { do: 'task'; title: string; due: string }
  | { do: 'email' }

export type LetterLine = { id: string; text: string; from: string }
export type Letter = { subject: string; intro: string; lines: LetterLine[]; closing: string; disclosure: string }
export type Report = { title: string; lines: { text: string; figures: Figure[] }[] }
export type Finding = { by: 'tester' | 'reviewer' | 'compliance'; item: string; message: string }

export type WorkKind = 'prep' | 'followup' | 'service' | 'onboarding'
export type Work = {
  id: string; kind: WorkKind; ref: string; householdId: string; title: string; version: number
  status: 'needs paraplanner' | 'needs advisor' | 'released' | 'blocked'
  claims: Claim[]; letter: Letter; report?: Report; actions: Action[]
  /** Problems found in each check round. An empty last round means it passed. */
  rounds: Finding[][]
  /** Indexes of actions already carried out. */
  done: number[]
}

export type Suggestion = {
  id: string; householdId: string; text: string; for: Role
  action: { type: 'start'; kind: WorkKind; ref: string } | { type: 'task'; title: string; due: string }
  status: 'open' | 'accepted' | 'dismissed'
}
export type CheckIn = { id: number; for: Role; text: string; workId: string }

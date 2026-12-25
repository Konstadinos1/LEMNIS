/** The five Protocol 28 programs in plain words. A test checks every method against the SDK's interface files. */
export interface CanisterMethod {
  /** Methods with the same rule share a line, separated by " / ". */
  name: string;
  kind: 'update' | 'query';
  who: string;
}

export interface CanisterSpec {
  id: 'identity' | 'compute' | 'storage' | 'database' | 'billing';
  name: string;
  file: string;
  role: string;
  methods: readonly CanisterMethod[];
  rules: readonly string[];
}

const SIGNED_IN = 'Anyone signed in';
const OPERATOR = 'The platform operator';
const YOUR_OWN = 'You, for your own';

export const PROTOCOL_28_CANISTERS: readonly CanisterSpec[] = [
  {
    id: 'identity',
    name: 'Identity',
    file: 'protocol-28/identity/main.mo',
    role: 'Who you are, which teams you belong to, and what each member may do.',
    methods: [
      { name: 'register', kind: 'update', who: SIGNED_IN },
      { name: 'createOrganization', kind: 'update', who: SIGNED_IN },
      { name: 'setMemberRole / removeMember', kind: 'update', who: 'Owners of the team' },
      { name: 'createLinkCode', kind: 'update', who: 'Owners of the team' },
      { name: 'redeemLinkCode', kind: 'update', who: 'Anyone signed in, once per code' },
      { name: 'getOrganization', kind: 'query', who: 'Its members and the platform operator' },
      { name: 'roleOf', kind: 'query', who: 'Anyone' },
      { name: 'getUserCount', kind: 'query', who: OPERATOR },
    ],
    rules: [
      'Someone who is not signed in can change nothing and read nothing private',
      'Nobody else can remove or demote the founder of a team',
      'An invite code works once and expires after 10 minutes. A team can have 20 waiting',
      'Only the operator can see how many people have registered',
    ],
  },
  {
    id: 'compute',
    name: 'Compute',
    file: 'protocol-28/compute/main.mo',
    role: 'What you want to run, the most you will pay for it, and what the provider charges.',
    methods: [
      { name: 'requestDeployment', kind: 'update', who: SIGNED_IN },
      { name: 'requestCloseDeployment', kind: 'update', who: 'The owner of the deployment' },
      { name: 'transitionDeployment', kind: 'update', who: 'The Akash bridge and the platform operator' },
      { name: 'listDeployments', kind: 'query', who: YOUR_OWN },
      { name: 'createInstance', kind: 'update', who: SIGNED_IN },
      { name: 'startInstance / stopInstance / terminateInstance', kind: 'update', who: 'The owner of the instance' },
      { name: 'setBridgePrincipal', kind: 'update', who: OPERATOR },
    ],
    rules: [
      'A price limit above half of what your cloud charges is refused, unless you accept a smaller saving',
      'A provider that asks for more than your limit is refused',
      'Closed and failed deployments stay that way, and a terminated instance never starts again',
      'You can have 50 live deployments, each within fixed limits for CPU, memory, disk and GPUs',
    ],
  },
  {
    id: 'storage',
    name: 'Storage',
    file: 'protocol-28/storage/main.mo',
    role: 'Small settings files. It is not meant for your data: Amazon S3 is far cheaper for that.',
    methods: [
      { name: 'createBucket', kind: 'update', who: SIGNED_IN },
      { name: 'uploadObject / deleteObject', kind: 'update', who: 'The owner of the bucket' },
      { name: 'setBucketVisibility / deleteBucket', kind: 'update', who: 'The owner of the bucket' },
      { name: 'getObject / listObjects', kind: 'query', who: 'The owner and the operator, or anyone if the bucket is public' },
      { name: 'listBuckets', kind: 'query', who: YOUR_OWN },
    ],
    rules: [
      'A bucket is private until its owner makes it public',
      'Names with "/" and paths with ".." are refused, so one bucket cannot reach into another',
      'Counts and sizes stay exact when a file is replaced or deleted',
      'A file can be 2 MiB and a bucket 64 MiB',
    ],
  },
  {
    id: 'database',
    name: 'Database',
    file: 'protocol-28/database/main.mo',
    role: 'Small tables of fields and values, kept apart for each owner.',
    methods: [
      { name: 'createTable', kind: 'update', who: SIGNED_IN },
      { name: 'insert / update / delete', kind: 'update', who: 'The owner of the table' },
      { name: 'deleteTable', kind: 'update', who: 'The owner of the table' },
      { name: 'get / list / queryByField', kind: 'query', who: 'The owner and the platform operator' },
      { name: 'listTables', kind: 'query', who: YOUR_OWN },
    ],
    rules: [
      'Only the owner can add, change or delete records',
      'Each table is stored on its own, so "app" can never read "app-prod"',
      'A search returns a record once, even if several of its fields match',
      'Record counts stay exact, and the size of each field is limited',
    ],
  },
  {
    id: 'billing',
    name: 'Billing',
    file: 'protocol-28/billing/main.mo',
    role: 'Your prepaid credit, what you were charged, and what your cloud would have cost.',
    methods: [
      { name: 'getOrCreateAccount', kind: 'update', who: SIGNED_IN },
      { name: 'deposit', kind: 'update', who: SIGNED_IN },
      { name: 'grantCredits', kind: 'update', who: OPERATOR },
      { name: 'charge / recordUsage', kind: 'update', who: 'Programs the operator has approved' },
      { name: 'addAuthorizedCharger / removeAuthorizedCharger', kind: 'update', who: OPERATOR },
      { name: 'setMarkupBps', kind: 'update', who: OPERATOR },
      { name: 'getSavingsSummary', kind: 'query', who: YOUR_OWN },
      { name: 'getBalance', kind: 'query', who: 'The account owner and the platform operator' },
      { name: 'getMarkupBps / listAuthorizedChargers', kind: 'query', who: 'Anyone' },
    ],
    rules: [
      'Only approved programs can charge an account, and anyone can look up which ones',
      'The same usage report is never charged twice, and the same payment never credited twice',
      'The markup cannot go above 25%',
      'Only the account owner and the operator can see a balance',
    ],
  },
];

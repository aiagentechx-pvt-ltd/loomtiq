import type { Meta, StoryObj } from '@storybook/react-vite';
import { ApprovalTrail, type ApprovalTrailStep } from '../components/approval-trail';

const grnTrailSteps: readonly ApprovalTrailStep[] = [
  {
    key: 'submit',
    kind: 'submitted',
    person: 'Ravi S',
    at: 'Submitted 11:02',
    state: 'done',
  },
  {
    key: 'mgr',
    kind: 'waiting',
    person: 'Anita P · Warehouse manager',
    state: 'current',
    yours: false,
  },
];

const waitingOnYouSteps: readonly ApprovalTrailStep[] = [
  {
    key: 'submit',
    kind: 'submitted',
    person: 'Priya M',
    at: '09:10',
    state: 'done',
  },
  {
    key: 'qa',
    kind: 'waiting',
    person: 'Dinesh R · QA head',
    at: 'Due 16:00',
    state: 'current',
    yours: true,
  },
];

const sentBackTrailSteps: readonly ApprovalTrailStep[] = [
  {
    key: 'submit',
    kind: 'submitted',
    person: 'Ravi Kumar',
    at: '09:10',
    state: 'done',
  },
  {
    key: 'l1',
    kind: 'approved',
    person: 'Anita Desai',
    at: '11:42',
    state: 'done',
  },
  {
    key: 'back',
    kind: 'sentBack',
    person: 'Priya Nair',
    at: '13:05',
    state: 'done',
  },
  {
    key: 'wait',
    kind: 'waiting',
    person: 'Ravi Kumar',
    state: 'current',
    yours: false,
  },
];

const meta = { title: 'ApprovalTrail', component: ApprovalTrail } satisfies Meta<
  typeof ApprovalTrail
>;
export default meta;
type Story = StoryObj<typeof meta>;

export const GrnConfirm: Story = {
  args: { steps: grnTrailSteps },
};

export const WaitingOnYou: Story = {
  args: { steps: waitingOnYouSteps },
};

export const SentBackThenWaiting: Story = {
  args: { steps: sentBackTrailSteps },
};

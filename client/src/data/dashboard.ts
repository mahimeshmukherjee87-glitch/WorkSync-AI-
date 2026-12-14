export interface ProjectSummary {
  id: string;
  name: string;
  description: string;
  initials: string;
  color: string;
  progress: number;
  due: string;
  people: string[];
  totalTasks: number;
  completedTasks: number;
}

export const mockProjects: ProjectSummary[] = [
  {
    id: 'atlas',
    name: 'Atlas website refresh',
    description: 'Brand and web experience',
    initials: 'AR',
    color: 'violet',
    progress: 72,
    due: 'Dec 18',
    people: ['AM', 'JL', 'SK'],
    totalTasks: 24,
    completedTasks: 17,
  },
  {
    id: 'launch',
    name: 'Q1 product launch',
    description: 'Go-to-market planning',
    initials: 'PL',
    color: 'blue',
    progress: 48,
    due: 'Jan 12',
    people: ['MN', 'AM', 'RB'],
    totalTasks: 31,
    completedTasks: 15,
  },
  {
    id: 'mobile',
    name: 'Mobile app beta',
    description: 'iOS and Android release',
    initials: 'MB',
    color: 'amber',
    progress: 86,
    due: 'Dec 22',
    people: ['JL', 'SK'],
    totalTasks: 18,
    completedTasks: 15,
  },
];

export interface Deadline {
  title: string;
  project: string;
  date: string;
  day: string;
  month: string;
  tone: 'urgent' | 'soon' | 'normal';
}

export const mockDeadlines: Deadline[] = [
  {
    title: 'Finalize homepage wireframes',
    project: 'Atlas website refresh',
    date: 'Today',
    day: '08',
    month: 'DEC',
    tone: 'urgent',
  },
  {
    title: 'Review beta feedback',
    project: 'Mobile app beta',
    date: 'Tomorrow',
    day: '09',
    month: 'DEC',
    tone: 'soon',
  },
  {
    title: 'Share launch brief',
    project: 'Q1 product launch',
    date: 'Dec 12',
    day: '12',
    month: 'DEC',
    tone: 'normal',
  },
];

export const mockActivity = [
  {
    initials: 'JL',
    name: 'Jordan Lee',
    action: 'completed',
    target: 'Mobile onboarding flow',
    time: '12 min ago',
    color: 'blue',
  },
  {
    initials: 'AM',
    name: 'Alex Morgan',
    action: 'commented on',
    target: 'Homepage wireframes',
    time: '38 min ago',
    color: 'violet',
  },
  {
    initials: 'SK',
    name: 'Sam Kim',
    action: 'created a task in',
    target: 'Q1 product launch',
    time: '1 hr ago',
    color: 'rose',
  },
];

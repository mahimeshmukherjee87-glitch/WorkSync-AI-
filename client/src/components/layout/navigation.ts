import {
  Bot,
  CalendarDays,
  FolderKanban,
  Gauge,
  LayoutDashboard,
  MessageSquareText,
  Settings,
  Sparkles,
  Users,
  Bell,
  BriefcaseBusiness,
  CheckSquare2,
  FileText,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  group: 'workspace' | 'collaborate' | 'intelligence' | 'manage';
}

export const navigationItems: NavItem[] = [
  { label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard, group: 'workspace' },
  { label: 'Workspaces', to: '/workspaces', icon: BriefcaseBusiness, group: 'workspace' },
  { label: 'Projects', to: '/projects', icon: FolderKanban, group: 'workspace' },
  { label: 'My tasks', to: '/tasks', icon: CheckSquare2, group: 'workspace' },
  { label: 'Team members', to: '/team', icon: Users, group: 'collaborate' },
  { label: 'Team chat', to: '/chat', icon: MessageSquareText, group: 'collaborate' },
  { label: 'Calendar', to: '/calendar', icon: CalendarDays, group: 'collaborate' },
  { label: 'Documents', to: '/documents', icon: FileText, group: 'collaborate' },
  { label: 'AI project planner', to: '/ai/planner', icon: Sparkles, group: 'intelligence' },
  { label: 'AI assistant', to: '/ai/assistant', icon: Bot, group: 'intelligence' },
  { label: 'Analytics', to: '/analytics', icon: Gauge, group: 'manage' },
  { label: 'Notifications', to: '/notifications', icon: Bell, group: 'manage' },
  { label: 'Settings', to: '/settings', icon: Settings, group: 'manage' },
];

export const groupLabels = {
  workspace: 'Workspace',
  collaborate: 'Collaborate',
  intelligence: 'Work smarter',
  manage: 'Manage',
} as const;

export const moduleDescriptions: Record<string, string> = {
  '/workspaces':
    'A shared home for the projects, people, and working agreements that bring your team together.',
  '/projects': 'Plan milestones, follow progress, and keep every project moving in one clear view.',
  '/tasks': 'A focused view of the work on your plate, grouped by what matters next.',
  '/team':
    'Meet your collaborators and get a clearer picture of how work is shared across the team.',
  '/chat': 'Keep project conversations close to the work and easy for everyone to follow.',
  '/calendar': 'See important milestones and deadlines across your projects at a glance.',
  '/documents': 'Keep project briefs, decisions, and useful references in one shared place.',
  '/ai/planner':
    'Turn a project idea into a thoughtful plan, milestones, and a practical first set of tasks.',
  '/ai/assistant':
    'Ask questions about your work and get helpful, context-aware answers from your team’s knowledge.',
  '/analytics':
    'Understand delivery, team capacity, and project momentum with clear, useful signals.',
  '/notifications': 'A calm inbox for updates that need your attention across the workspace.',
  '/settings': 'Shape your workspace preferences and make WorkSync AI feel right for your team.',
};

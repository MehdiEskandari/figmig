export const settingsTabs = [{ id: 'account', label: 'Account' }, { id: 'community', label: 'Community' }, { id: 'notifications', label: 'Notifications' }, { id: 'security', label: 'Security' }] as const;
export type SettingsTab = typeof settingsTabs[number]['id'];
export function isSettingsTab(value: unknown): value is SettingsTab { return settingsTabs.some(tab => tab.id === value); }
export const notificationPreferenceSections = [
  {
    id: "fileComments",
    label: "File comments",
    options: [
      { value: "all", label: "All comments, mentions, and replies" },
      { value: "mentions", label: "Only mentions and replies" },
      { value: "none", label: "None" }
    ]
  },
  {
    id: "invites",
    label: "Invites and requests",
    options: [
      { value: "all", label: "All types of invites and requests" },
      { value: "response", label: "Only invites and requests that need my response" },
      { value: "none", label: "None" }
    ]
  },
  {
    id: "communityComments",
    label: "Community comments",
    options: [
      { value: "all", label: "All comments on my published resources" },
      { value: "mentions", label: "Only mentions and replies" },
      { value: "none", label: "None" }
    ]
  },
  {
    id: "workspace",
    label: "Workspace",
    options: [
      { value: "all", label: "All activity on my workspace" },
      { value: "none", label: "None" }
    ]
  },
  {
    id: "userGroups",
    label: "User groups",
    options: [
      { value: "shared", label: "Shared resources and when added to user groups" },
      { value: "resources", label: "Only shared resources" },
      { value: "none", label: "None" }
    ]
  }
] as const;

export function isSettingsPreferenceValid(group: string, value: string) { return notificationPreferenceSections.some(section => section.id === group && section.options.some(option => option.value === value)); }

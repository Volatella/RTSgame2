export interface UpdateInfo {
  state: 'current' | 'behind' | 'dirty' | 'offline' | 'nogit';
  branch?: string;
  behind?: number;
  lockChanged?: boolean;
}
export function checkForUpdate(): UpdateInfo;
export function applyUpdate(): boolean;

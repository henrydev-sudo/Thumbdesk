/** The name a project has until the person names it or gives the video a title. */
export const DEFAULT_PROJECT_NAME = 'New thumbnail';
const MAX_PROJECT_NAME = 80;

/** The project name taken from a video title, or null for an empty title (docs/08 #16). */
export function projectNameFromTitle(title: string): string | null {
  const name = title.trim().replace(/\s+/g, ' ').slice(0, MAX_PROJECT_NAME).trim();
  return name.length > 0 ? name : null;
}

/**
 * The name after the video title changes. A name the person typed is kept; the default name,
 * or one that was itself taken from the old title, follows the new title. An empty new
 * title leaves the name as it is.
 */
export function nameAfterTitleChange(currentName: string, oldTitle: string | null, newTitle: string): string {
  const isAutomatic = currentName === DEFAULT_PROJECT_NAME || (oldTitle !== null && currentName === projectNameFromTitle(oldTitle));
  if (!isAutomatic) return currentName;
  return projectNameFromTitle(newTitle) ?? currentName;
}

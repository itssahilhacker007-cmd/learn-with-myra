export const destinations = ['Home', 'Subjects', 'Classroom', 'Practice', 'Activities', 'My Progress', 'Settings'] as const;
export type Destination = typeof destinations[number];
export type AvailableDestination = 'Home' | 'Subjects';

export const initialDestination: AvailableDestination = 'Home';

export function isAvailable(destination: string): destination is AvailableDestination {
  return destination === 'Home' || destination === 'Subjects';
}

export function selectDestination(current: AvailableDestination, requested: string): AvailableDestination {
  return isAvailable(requested) ? requested : current;
}

// Subjects is the only child view in the shell preview.
export function parentDestination(): AvailableDestination {
  return initialDestination;
}

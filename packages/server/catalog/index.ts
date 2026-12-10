import { mathResources } from './math-resources';
import { englishResources } from './english-resources';
import { politicsResources } from './politics-resources';
import { validateResources } from './resource-types';

// Validate IDs across subjects as well as within each data file.
export const resources = validateResources([...mathResources, ...englishResources, ...politicsResources]);

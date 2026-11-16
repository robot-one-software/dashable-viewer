
'use client';

import * as LucideIcons from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

// Helper to convert PascalCase to kebab-case
const toKebabCase = (str: string) =>
  str.replace(/([a-z0-9]|(?=[A-Z]))([A-Z])/g, '$1-$2').toLowerCase();

// The lucide-react library exports all icons as PascalCase components.
// We can get all of them by importing everything and filtering the keys.
const iconComponentMap: Record<string, LucideIcon> = {};

// Filter the exports to only include icon components.
// By convention, they are in PascalCase. We also exclude known library helpers.
const excludedExports = new Set(['createLucideIcon', 'Icon', 'LucideProvider', 'default']);
const validIconComponentNames = Object.keys(LucideIcons).filter(name => 
  /^[A-Z]/.test(name) && !excludedExports.has(name)
);

validIconComponentNames.forEach(name => {
  const kebabName = toKebabCase(name);
  iconComponentMap[kebabName] = (LucideIcons as any)[name];
});

// Sort the names alphabetically for a predictable order in the dropdown
const sortedIconNames = Object.keys(iconComponentMap).sort((a, b) => a.localeCompare(b));

export const icons = iconComponentMap;
export const iconNames = sortedIconNames;

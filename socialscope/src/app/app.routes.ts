import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', redirectTo: 'intake', pathMatch: 'full' },
  {
    path: 'intake',
    loadComponent: () =>
      import('./features/intake/intake.page').then((m) => m.IntakePage),
  },
  {
    path: 'studio',
    loadComponent: () =>
      import('./features/studio/studio.page').then((m) => m.StudioPage),
  },
  {
    path: 'listings',
    loadComponent: () =>
      import('./features/workbench/workbench.page').then((m) => m.WorkbenchPage),
  },
  {
    path: 'brand',
    loadComponent: () =>
      import('./features/brand-dna/brand-dna.page').then((m) => m.BrandDnaPage),
  },
  { path: '**', redirectTo: 'intake' },
];

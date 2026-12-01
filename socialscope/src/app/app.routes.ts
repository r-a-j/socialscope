import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', redirectTo: 'products', pathMatch: 'full' },
  {
    path: 'products',
    loadComponent: () =>
      import('./features/intake/intake.page').then((m) => m.IntakePage),
  },
  { path: 'intake', redirectTo: 'products', pathMatch: 'full' },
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
  { path: '**', redirectTo: 'products' },
];

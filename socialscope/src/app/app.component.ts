import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ImageSafetyService } from './core/services/image-safety.service';
import { BrandStore } from './core/store/brand.store';
import { WorkspaceStore } from './core/store/workspace.store';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppComponent {
  readonly brand = inject(BrandStore);
  readonly workspace = inject(WorkspaceStore);
  readonly safety = inject(ImageSafetyService);

  readonly navItems = [
    { path: '/intake', label: 'Intake', shortLabel: 'Intake' },
    { path: '/studio', label: 'Visual Studio', shortLabel: 'Studio' },
    { path: '/listings', label: 'Listings', shortLabel: 'Listings' },
    { path: '/brand', label: 'Brand DNA', shortLabel: 'Brand' },
  ] as const;
}

import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ImageSafetyService } from './core/services/image-safety.service';
import { StudioApiService } from './core/services/studio-api.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppComponent implements OnInit {
  readonly api = inject(StudioApiService);
  readonly safety = inject(ImageSafetyService);

  readonly navItems = [
    { path: '/intake', label: 'Intake', shortLabel: 'Intake', icon: 'camera' },
    { path: '/studio', label: 'Visual Studio', shortLabel: 'Studio', icon: 'sparkles' },
    { path: '/listings', label: 'Listings', shortLabel: 'Listings', icon: 'layers' },
    { path: '/brand', label: 'Brand DNA', shortLabel: 'Brand', icon: 'palette' },
  ] as const;

  ngOnInit(): void {
    void this.api.fetchHealth();
    void this.api.loadInstagramPosts();
  }
}

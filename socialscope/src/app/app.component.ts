import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { IonApp } from '@ionic/angular';
import { filter } from 'rxjs';
import { ImageSafetyService } from './core/services/image-safety.service';
import { BrandStore } from './core/store/brand.store';
import { WorkspaceStore } from './core/store/workspace.store';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [IonApp, RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppComponent {
  readonly brand = inject(BrandStore);
  readonly workspace = inject(WorkspaceStore);
  readonly safety = inject(ImageSafetyService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly scrollViewport = viewChild<ElementRef<HTMLElement>>('scrollViewport');

  readonly navItems = [
    { path: '/intake', label: 'Intake', shortLabel: 'Intake' },
    { path: '/studio', label: 'Visual Studio', shortLabel: 'Studio' },
    { path: '/listings', label: 'Listings', shortLabel: 'Listings' },
    { path: '/brand', label: 'Brand DNA', shortLabel: 'Brand' },
  ] as const;

  constructor() {
    this.router.events
      .pipe(
        filter((ev): ev is NavigationEnd => ev instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        const el = this.scrollViewport()?.nativeElement;
        if (el) {
          el.scrollTo({ top: 0, behavior: 'instant' });
        }
      });
  }
}

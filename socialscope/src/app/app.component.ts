import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { IonApp } from '@ionic/angular';
import { filter } from 'rxjs';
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
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly scrollViewport = viewChild<ElementRef<HTMLElement>>('scrollViewport');
  readonly currentPath = signal('/products');

  readonly navItems = [
    { path: '/products', label: 'Products', shortLabel: 'Products' },
    { path: '/studio', label: 'Studio', shortLabel: 'Studio' },
    { path: '/listings', label: 'Listings', shortLabel: 'Listings' },
    { path: '/brand', label: 'Brand & Settings', shortLabel: 'Brand' },
  ] as const;

  readonly showContextBar = computed(() => {
    const path = this.currentPath();
    return Boolean(
      this.workspace.activeProduct() && (path.startsWith('/studio') || path.startsWith('/listings')),
    );
  });

  constructor() {
    this.currentPath.set(this.router.url || '/products');
    this.router.events
      .pipe(
        filter((ev): ev is NavigationEnd => ev instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((ev) => {
        this.currentPath.set(ev.urlAfterRedirects);
        const el = this.scrollViewport()?.nativeElement;
        if (el) {
          el.scrollTo({ top: 0, behavior: 'instant' });
        }
      });
  }

  async onQuickSwitchProduct(productId: string): Promise<void> {
    if (!productId || productId === this.workspace.activeProductId()) return;
    await this.workspace.openProductById(productId);
  }
}

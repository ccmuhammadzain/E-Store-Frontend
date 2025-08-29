import { Component, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AuthService } from '../../core/services/auth.service';
import { Router } from '@angular/router';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-login',
  imports: [CommonModule, FormsModule],
  templateUrl: './login.component.html',
  styleUrl: './login.component.css',
})
export class LoginComponent {
  username = '';
  password = '';
  message = '';
  submitting = signal(false);

  constructor(
    private authService: AuthService,
    private router: Router
  ) {}

  onLogin() {
    this.message = '';
    const u = this.username.trim();
    if (!u || !this.password) {
      this.message = 'Username and password are required.';
      return;
    }
    if (this.submitting()) return;
    this.submitting.set(true);
    this.authService.login(u, this.password).subscribe({
      next: (res) => {
        // Already persisted in service handleLoginResponse inside login()
        this.router.navigate(['/home']);
        this.submitting.set(false);
      },
      error: (err: Error) => {
        this.message = err.message || 'Login failed.';
        this.submitting.set(false);
      }
    });
  }
}

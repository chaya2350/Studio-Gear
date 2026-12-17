import { Component, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ApiService, ApprovalSigner, TeacherImportResponse, UnknownSpecializationItem } from '../../services/api.service';
import { AuthService, PermissionAction, PermissionFeature, PermissionsConfiguration, RolePermissionSet, SystemRole, UserRole } from '../../services/auth.service';
import { TracksComponent } from '../tracks/tracks';
import { UserPresenceComponent } from './user-presence';
import { ApprovalSignersManagerComponent } from './approval-signers-manager';
import { SpecializationPickerComponent } from '../../components/specialization-picker/specialization-picker';
import { SpecializationMapperComponent } from '../../components/specialization-mapper/specialization-mapper';
type AdminSection = 'tracks' | 'students' | 'approvals' | 'users' | 'teachers' | 'schedule_admin' | 'permissions';

type FamilyLeaveEvent = 'wedding' | 'engagement';
interface FamilyLeaveRule {
enabled: boolean;
days_before: number;
days_after: number;
until_wedding: boolean;
max_days: number | null;
}
interface CustomFamilyLeaveRule extends FamilyLeaveRule {
id: string;
label: string;
}
type FamilyLeaveSettings = Record<FamilyLeaveEvent, FamilyLeaveRule> & { custom: CustomFamilyLeaveRule[] };

interface UserAccount {
id: number;
name: string;
email: string;
role: UserRole;
role_name?: string;
active: number;
created_at: string;
coordinator_track?: string | null;
}

@Component({
selector: 'app-admin',
imports: [CommonModule, FormsModule, TracksComponent, UserPresenceComponent, ApprovalSignersManagerComponent, SpecializationPickerComponent, SpecializationMapperComponent],
template: `
<div class="page-header">
<div>
<h1> ניהול מערכת</h1>
<p class="subtitle">בחרי תחום לניהול</p>
</div>
</div>

<div class="section-tabs" role="tablist">
<button
*ngFor="let s of sections()"
type="button"
role="tab"
class="section-tab"
[class.active]="activeSection() === s.id"
[attr.aria-selected]="activeSection() === s.id"
(click)="openSection(s.id)"
>
<span class="tab-icon">{{ s.icon }}</span>
<span>{{ s.label }}</span>
</button>
</div>

<div *ngIf="activeSection() === 'users'" class="users-tab">

  <!-- מי במערכת עכשיו + פעילות יומית -->
  <app-user-presence *ngIf="auth.user()?.role === 'admin'"></app-user-presence>

  <!-- יצירת חשבון חדש -->
  <div class="card admin-card">
    <div class="section-title">יצירת חשבון חדש</div>
    <p class="user-help">סיסמה ראשונית חייבת להכיל לפחות 12 תווים.</p>
    <div class="user-form">
      <input [(ngModel)]="newUser.name" placeholder="שם מלא" aria-label="שם מלא">
      <input [(ngModel)]="newUser.email" type="email" placeholder="אימייל" aria-label="אימייל">
      <div class="password-input-wrap">
        <input [(ngModel)]="newUser.password" [type]="showNewUserPassword() ? 'text' : 'password'" placeholder="סיסמה ראשונית" aria-label="סיסמה ראשונית">
        <button class="password-visibility" type="button" (click)="showNewUserPassword.update(v => !v)">
          <svg *ngIf="!showNewUserPassword()" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.7"/></svg>
          <svg *ngIf="showNewUserPassword()" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="m3 3 18 18M10.6 6.2A10.8 10.8 0 0 1 12 6c6.1 0 9.5 6 9.5 6a15.4 15.4 0 0 1-3.1 3.7M6.2 6.7C3.8 8.2 2.5 12 2.5 12s3.4 6 9.5 6c1.2 0 2.3-.3 3.3-.7"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>
        </button>
      </div>
      <select [(ngModel)]="newUser.role" aria-label="תפקיד">
        <option *ngFor="let role of systemRoles()" [value]="role.role_key">{{ role.name }}</option>
      </select>
      <button class="btn btn-primary" (click)="createUser()">יצירת חשבון</button>
    </div>
    <div *ngIf="userError()" class="alert alert-error" style="margin-top:10px" role="alert">{{ userError() }}</div>
    <div *ngIf="passwordMessage()" class="alert alert-success" style="margin-top:10px" role="status">{{ passwordMessage() }}</div>
  </div>

  <!-- קביעת סיסמה -->
  <div *ngIf="passwordTarget() as target" class="card admin-card set-password">
    <div class="set-password-heading">
      <div class="password-lock-icon" aria-hidden="true">✦</div>
      <div>
        <h3>קביעת סיסמה חדשה</h3>
        <p>עבור {{ target.name }} · לפחות 12 תווים</p>
      </div>
    </div>
    <label class="password-label" for="new-user-password">סיסמה חדשה</label>
    <div class="password-input-wrap">
      <input id="new-user-password" [type]="showNewPassword() ? 'text' : 'password'" autocomplete="new-password" minlength="12" maxlength="128" required [value]="newPassword()" placeholder="הקלידי סיסמה חדשה" (input)="newPassword.set($any($event.target).value)" (keyup.enter)="savePassword()">
      <button class="password-visibility" type="button" (click)="showNewPassword.update(value => !value)" [attr.aria-label]="showNewPassword() ? 'הסתרת הסיסמה' : 'הצגת הסיסמה'">
        <svg *ngIf="!showNewPassword()" viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.7"/></svg>
        <svg *ngIf="showNewPassword()" viewBox="0 0 24 24" aria-hidden="true"><path d="m3 3 18 18M10.6 6.2A10.8 10.8 0 0 1 12 6c6.1 0 9.5 6 9.5 6a15.4 15.4 0 0 1-3.1 3.7M6.2 6.7C3.8 8.2 2.5 12 2.5 12s3.4 6 9.5 6c1.2 0 2.3-.3 3.3-.7"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>
      </button>
    </div>
    <div class="password-hint" [class.password-ready]="newPassword().length >= 12">
      <span class="password-hint-mark">{{ newPassword().length >= 12 ? '✓' : 'i' }}</span>
      {{ newPassword().length >= 12 ? 'אורך הסיסמה תקין' : 'הסיסמה צריכה להכיל לפחות 12 תווים' }}
      <span class="password-count">{{ newPassword().length }}/128</span>
    </div>
    <div class="password-actions">
      <button class="btn btn-primary" type="button" [disabled]="newPassword().length < 12 || newPassword().length > 128 || savingPassword()"
              [attr.aria-label]="savingPassword() ? 'שומרת סיסמה' : 'שמירת סיסמה'" (click)="savePassword()">
        <span *ngIf="savingPassword()" class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
        <ng-container *ngIf="!savingPassword()">שמירת סיסמה</ng-container>
      </button>
      <button class="btn btn-secondary" type="button" [disabled]="savingPassword()" (click)="passwordTarget.set(null)">ביטול</button>
    </div>
  </div>

  <!-- סיסמה זמנית -->
  <div *ngIf="resetResult() as r" class="card admin-card alert alert-success" role="status">
    סיסמה זמנית עבור <strong>{{ r.name }}</strong>:
    <code class="temp-password">{{ r.password }}</code>
    <br>הסיסמה מוצגת פעם אחת בלבד. העבירי אותה למשתמשת.
    <button class="btn btn-secondary" style="margin-top:8px" type="button" (click)="resetResult.set(null)">הסתרה</button>
  </div>

  <!-- רשימת משתמשות -->
  <div class="card admin-card">
    <div class="section-title">רשימת משתמשות</div>
    <p class="user-help">שינוי תפקיד, קביעת סיסמה, הפעלה/השבתה ומחיקה.</p>
    <div class="user-list">
      <div *ngFor="let user of users()" class="user-row">
        <div class="user-info">
          <strong>{{ user.name }}</strong>
          <span>{{ user.email }} · {{ user.active ? 'פעילה' : 'מושבתת' }}</span>
          <span *ngIf="isCoordinatorRole(user.role) && user.coordinator_track" class="coordinator-track-badge">מסלול: {{ user.coordinator_track }}</span>
        </div>
        <select [ngModel]="user.role" (ngModelChange)="updateUser(user, $event, !!user.active)"
          [disabled]="user.id === auth.user()?.id" aria-label="תפקיד משתמשת">
          <option *ngFor="let role of systemRoles()" [value]="role.role_key">{{ role.name }}</option>
        </select>
        <div class="user-row-actions">
          <button class="btn btn-secondary btn-sm" [disabled]="user.id === auth.user()?.id" (click)="startEditUser(user)" title="עריכת פרטים">✏️ עריכה</button>
          <button class="btn btn-secondary btn-sm" [disabled]="user.id === auth.user()?.id" (click)="startSetPassword(user)">סיסמה</button>
          <button class="btn btn-secondary btn-sm" [disabled]="user.id === auth.user()?.id" (click)="resetPassword(user)">איפוס</button>
          <button class="btn btn-sm" [class.btn-danger]="user.active" [class.btn-secondary]="!user.active"
            [disabled]="user.id === auth.user()?.id" (click)="updateUser(user, user.role, !user.active)">
            {{ user.active ? 'השבתה' : 'הפעלה' }}
          </button>
          <button class="btn btn-danger btn-sm" [disabled]="user.id === auth.user()?.id" (click)="deleteUser(user)" title="מחיקה לצמיתות">🗑</button>
        </div>
      </div>
    </div>
  </div>

</div>

<div *ngIf="activeSection() === 'permissions'" class="users-tab">

  <div class="card admin-card permissions-page-card">
    <div class="permissions-heading">
      <div class="permissions-heading-icon" aria-hidden="true">✓</div>
      <div>
        <div class="section-title">ניהול תפקידים והרשאות</div>
        <p class="user-help">בחרי תפקיד, ואז הגדירי בדיוק מה מותר לו לעשות בכל תחום במערכת.</p>
      </div>
    </div>

    <div class="permission-key">
      <div><strong>צפייה</strong><span>לפתוח ולקרוא מידע בתחום</span></div>
      <div><strong>הוספה</strong><span>ליצור רשומה או פריט חדש</span></div>
      <div><strong>עריכה</strong><span>לעדכן מידע קיים</span></div>
      <div><strong>מחיקה</strong><span>למחוק או לבטל פריט</span></div>
      <p class="permission-key-note">ייבוא נתונים דורש גם הרשאת הוספה וגם הרשאת עריכה.</p>
    </div>

    <div class="role-create-panel">
      <div>
        <strong>תפקיד חדש</strong>
        <span>התפקיד ייווצר ללא הרשאות — בחרי עבורו גישה לאחר מכן.</span>
      </div>
      <div class="role-create-row">
        <input class="admin-input" [value]="newRoleName()" (input)="newRoleName.set($any($event.target).value)"
               placeholder="למשל: רכזת שכבה" aria-label="שם תפקיד חדש" maxlength="60" (keyup.enter)="createRole()">
        <button class="btn btn-primary" type="button" [disabled]="!newRoleName().trim() || savingRole()" (click)="createRole()">יצירת תפקיד</button>
      </div>
    </div>

    <div *ngIf="permissionsError()" class="alert alert-error" role="alert">{{ permissionsError() }}</div>
    <div *ngIf="permissionsMessage()" class="alert alert-success" role="status">{{ permissionsMessage() }}</div>

    <ng-container *ngIf="permissionConfig() as config">
      <div class="permission-role-panel">
        <label class="role-select-label">
          <span>תפקיד לעריכת הרשאות</span>
          <select [ngModel]="selectedPermissionRole()" (ngModelChange)="selectPermissionRole($event)">
            <option *ngFor="let role of config.roles" [value]="role.role_key">{{ role.name }}</option>
          </select>
        </label>

        <ng-container *ngIf="selectedRolePermissions() as selectedRole">
          <div class="permission-summary">
            <div>
              <span class="permission-summary-label">תפקיד נבחר</span>
              <strong>{{ selectedRole.name }}</strong>
            </div>
            <div>
              <span class="permission-summary-label">תחומים עם הרשאה</span>
              <strong>{{ permissionSummary(selectedRole, config).areas }} מתוך {{ config.catalog.length }}</strong>
            </div>
            <div>
              <span class="permission-summary-label">הרשאות פעילות</span>
              <strong>{{ permissionSummary(selectedRole, config).granted }} מתוך {{ permissionSummary(selectedRole, config).total }}</strong>
            </div>
          </div>

          <div *ngIf="selectedRole.role_key === 'admin'" class="admin-role-notice">
            למנהלת המערכת יש תמיד גישה מלאה לכל התחומים. לא ניתן לשנות הרשאות אלה.
          </div>

          <div *ngIf="selectedRole.role_key !== 'admin'" class="permission-presets">
            <span>בחירה מהירה:</span>
            <button type="button" class="permission-preset" [disabled]="savingRole()" (click)="setPermissionPreset('view')">צפייה בלבד</button>
            <button type="button" class="permission-preset" [disabled]="savingRole()" (click)="setPermissionPreset('full')">גישה מלאה</button>
            <button type="button" class="permission-preset permission-preset-muted" [disabled]="savingRole()" (click)="setPermissionPreset('none')">ניקוי כל ההרשאות</button>
          </div>

          <div class="permission-groups">
            <section *ngFor="let group of permissionGroups(config)" class="permission-group">
              <h3>{{ group.label }}</h3>
              <div *ngFor="let feature of group.features" class="permission-feature">
                <div class="permission-feature-info">
                  <strong>{{ feature.label }}</strong>
                  <span>{{ feature.description }}</span>
                </div>
                <div class="permission-feature-actions">
                  <ng-container *ngFor="let action of config.actions">
                    <label *ngIf="action === 'view' || feature.supportsChange !== false"
                           class="permission-choice"
                           [class.permission-choice-allowed]="selectedRole.permissions[feature.key][action]"
                           [class.permission-choice-disabled]="selectedRole.role_key === 'admin' || savingRole()"
                           [attr.title]="feature.label + ' — ' + featureActionLabel(feature, action)">
                      <input type="checkbox" [checked]="selectedRole.permissions[feature.key][action]"
                             [disabled]="selectedRole.role_key === 'admin' || savingRole()"
                             [attr.aria-label]="feature.label + ' — ' + featureActionLabel(feature, action)"
                             (change)="setRolePermission(feature.key, action, $any($event.target).checked)">
                      <span class="permission-choice-mark" aria-hidden="true">{{ selectedRole.permissions[feature.key][action] ? '✓' : '×' }}</span>
                      <span>{{ featureActionLabel(feature, action) }}</span>
                    </label>
                    <span *ngIf="action !== 'view' && feature.supportsChange === false" class="permission-not-supported">—</span>
                  </ng-container>
                </div>
              </div>
            </section>
          </div>

          <div *ngIf="selectedRole.role_key !== 'admin'" class="permissions-save-bar">
            <span>{{ permissionsDirty() ? 'יש שינויים שעדיין לא נשמרו' : 'כל השינויים שמורים' }}</span>
            <button class="btn btn-primary" type="button"
                    [disabled]="savingRole() || !permissionsDirty()"
                    [attr.aria-label]="savingRole() ? 'שומרת הרשאות' : 'שמירת הרשאות'"
                    (click)="saveRolePermissions()">
              <span *ngIf="savingRole()" class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
              <ng-container *ngIf="!savingRole()">שמירת הרשאות</ng-container>
            </button>
          </div>
        </ng-container>
      </div>
    </ng-container>
  </div>

</div>

<!-- modal עריכת פרטים -->
<div *ngIf="editingUser()" class="modal-backdrop" (click)="editingUser.set(null)">
  <div class="modal-card" (click)="$event.stopPropagation()">
    <div class="modal-title">עריכת פרטי משתמשת</div>
    <div class="form-group">
      <label>שם מלא *</label>
      <input [(ngModel)]="editUserDraft.name" placeholder="שם מלא">
    </div>
    <div class="form-group">
      <label>אימייל *</label>
      <input [(ngModel)]="editUserDraft.email" type="email" placeholder="כתובת אימייל" dir="ltr">
    </div>
    <div class="form-group" *ngIf="isCoordinatorRole(editingUser()!.role)">
      <label>מסלול מנוהל</label>
      <select [(ngModel)]="editUserDraft.coordinator_track" [disabled]="loadingTracks()">
        <option value="">— ללא מסלול —</option>
        <option *ngFor="let t of trackNames()" [value]="t">{{ t }}</option>
      </select>
      <span *ngIf="loadingTracks()" class="loading-dots" role="status" aria-label="טעינת מסלולים"><i></i><i></i><i></i></span>
    </div>
    <p *ngIf="userError()" class="alert alert-error" style="margin:0 0 8px;">{{ userError() }}</p>
    <div class="modal-actions">
      <button class="btn btn-primary" [disabled]="savingEditUser()"
              [attr.aria-label]="savingEditUser() ? 'שומרת שינויים' : 'שמור שינויים'" (click)="saveEditUser()">
        <span *ngIf="savingEditUser()" class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
        <ng-container *ngIf="!savingEditUser()">שמור שינויים</ng-container>
      </button>
      <button class="btn btn-secondary" (click)="editingUser.set(null); userError.set('')">ביטול</button>
    </div>
  </div>
</div>

<div *ngIf="typedConfirmation()" class="modal-backdrop confirmation-backdrop"
     (click)="cancelTypedConfirmation()" (keydown.escape)="cancelTypedConfirmation()">
  <section class="modal-card confirmation-card" role="dialog" aria-modal="true"
           aria-labelledby="typed-confirmation-title" (click)="$event.stopPropagation()">
    <div class="confirmation-icon" aria-hidden="true">!</div>
    <h2 id="typed-confirmation-title" class="modal-title">אישור פעולה בלתי הפיכה</h2>
    <p class="confirmation-description">{{ typedConfirmation()!.description }}</p>
    <p class="confirmation-instruction">כדי להמשיך, הקלידי בדיוק:</p>
    <strong class="confirmation-phrase" dir="auto">{{ typedConfirmation()!.expected }}</strong>
    <input class="confirmation-input" type="text" autocomplete="off"
           [ngModel]="typedConfirmationInput()"
           (ngModelChange)="typedConfirmationInput.set($event)"
           [attr.aria-label]="'הקלידי: ' + typedConfirmation()!.expected"
           (keyup.enter)="confirmTypedAction()">
    <div class="modal-actions confirmation-actions">
      <button class="btn btn-danger" type="button"
              [disabled]="typedConfirmationInput() !== typedConfirmation()!.expected"
              (click)="confirmTypedAction()">{{ typedConfirmation()!.confirmLabel }}</button>
      <button class="btn btn-secondary" type="button" (click)="cancelTypedConfirmation()">ביטול</button>
    </div>
  </section>
</div>
<app-tracks *ngIf="activeSection() === 'tracks'"></app-tracks>

<div *ngIf="activeSection() === 'students' && canPromoteStudents()" class="card admin-card admin-promotion-card">
  <div>
    <div class="section-title">העלאת שנה</div>
    <p class="user-help">עולה לשנה א׳ תעלה לשנה א׳, שנה א׳ לשנה ב׳, שנה ב׳ לשנה ג׳ ללא מקבילה, ושנה ג׳ לבוגרות. המקבילות יישמרו עד המעבר לשנה ג׳.</p>
  </div>
  <div class="admin-promotion-actions">
    <button class="btn btn-primary" type="button" [disabled]="promoting() || undoingPromotion()"
            [attr.aria-label]="promoting() ? 'מעלה שנה' : 'העלאת שנה'" (click)="requestYearPromotion()">
      <span *ngIf="promoting()" class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
      <ng-container *ngIf="!promoting()">העלאת שנה</ng-container>
    </button>
    <button class="btn btn-secondary" type="button"
            [disabled]="!canUndoPromotion() || undoingPromotion() || promoting()"
            [attr.aria-label]="undoingPromotion() ? 'מחזירה את השנה לאחור' : 'החזרת שנה לאחור'" (click)="undoYearPromotion()">
      <span *ngIf="undoingPromotion()" class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
      <ng-container *ngIf="!undoingPromotion()">החזרת שנה לאחור</ng-container>
    </button>
    <small *ngIf="!canUndoPromotion()">הכפתור יופעל לאחר העלאת שנה.</small>
  </div>
  <div *ngIf="promotionMessage()" class="alert alert-success" role="status">{{ promotionMessage() }}</div>
  <div *ngIf="promotionError()" class="alert alert-error" role="alert">{{ promotionError() }}</div>
</div>

<!-- הוספת תלמידה ידנית — admin ומזכירות בלבד -->
<div *ngIf="activeSection() === 'students' && canAddStudent()" class="card" style="max-width:760px; margin-bottom:16px;">
  <div class="section-title">➕ רישום תלמידה חדשה</div>

  <!-- זהות ושם -->
  <div class="reg-section-title">זהות</div>
  <div class="form-row">
    <div class="form-group"><label>ת.ז. *</label><input [(ngModel)]="newStudentDraft.id_number" placeholder="7–9 ספרות" maxlength="9"></div>
    <div class="form-group"><label>שם משפחה *</label><input [(ngModel)]="newStudentDraft.name" placeholder="שם משפחה"></div>
    <div class="form-group"><label>שם פרטי *</label><input [(ngModel)]="newStudentDraft.first_name" placeholder="שם פרטי"></div>
    <div class="form-group"><label>שם חיבה</label><input [(ngModel)]="newStudentDraft.nickname" placeholder="שם חיבה"></div>
  </div>
  <div class="form-row">
    <div class="form-group"><label>ת. לידה לועזי</label><input type="date" [(ngModel)]="newStudentDraft.birth_date"></div>
    <div class="form-group"><label>ת. לידה עברי</label><input [(ngModel)]="newStudentDraft.birth_date_hebrew" placeholder="כ״ה חשוון תשפ״ז"></div>
    <div class="form-group"><label>ארץ לידה</label><input [(ngModel)]="newStudentDraft.birth_country" placeholder="ישראל"></div>
    <div class="form-group"><label>זהות פקטיבי</label><input [(ngModel)]="newStudentDraft.fake_id" placeholder="מס׳ זהות פקטיבי"></div>
  </div>

  <!-- שנה ומסלול -->
  <div class="reg-section-title">שנה ומסלול</div>
  <div class="form-row">
    <div class="form-group"><label>שנה</label>
      <select [(ngModel)]="newStudentDraft.year">
        <option value="">בחרי שנה</option>
        <option value="עולה לשנה א׳">עולה לשנה א׳</option>
        <option value="א">שנה א׳</option>
        <option value="ב">שנה ב׳</option>
      </select>
    </div>
    <div class="form-group" *ngIf="newStudentDraft.year !== 'ג'"><label>מקבילה</label><input [(ngModel)]="newStudentDraft.parallel" placeholder="1, 2, 3..."></div>
    <div class="form-group"><label>מגמה</label><input [(ngModel)]="newStudentDraft.track" placeholder="מגמה"></div>
    <div class="form-group"><label>התמחות 1</label><input [(ngModel)]="newStudentDraft.specialization1" placeholder="התמחות ראשונה"></div>
  </div>
  <div class="form-row">
    <div class="form-group"><label>התמחות 2</label><input [(ngModel)]="newStudentDraft.specialization2" placeholder="התמחות שנייה"></div>
    <div class="form-group">
      <label>אופציה ב</label>
      <div class="check-field">
        <select [(ngModel)]="newStudentDraft.option_b" style="flex:1">
          <option value="">—</option>
          <option value="א">א</option>
          <option value="ב">ב</option>
        </select>
      </div>
    </div>
    <div class="form-group">
      <label>הוראה</label>
      <div class="check-field">
        <label class="checkbox-label">
          <input type="checkbox" [(ngModel)]="newStudentDraft.teaching"> ✓ כן
        </label>
      </div>
    </div>
    <div class="form-group">
      <label>פרח</label>
      <div class="check-field">
        <label class="checkbox-label">
          <input type="checkbox" [(ngModel)]="newStudentDraft.practice_teaching"> ✓ כן
        </label>
      </div>
    </div>
  </div>

  <!-- כתובת -->
  <div class="reg-section-title">כתובת ויצירת קשר</div>
  <div class="form-row">
    <div class="form-group"><label>כתובת</label><input [(ngModel)]="newStudentDraft.address" placeholder="שם רחוב"></div>
    <div class="form-group"><label>מספר בית</label><input [(ngModel)]="newStudentDraft.house_number" placeholder="מספר"></div>
    <div class="form-group"><label>עיר</label><input [(ngModel)]="newStudentDraft.city" placeholder="עיר"></div>
    <div class="form-group"><label>מיקוד</label><input [(ngModel)]="newStudentDraft.zip" placeholder="מיקוד"></div>
  </div>
  <div class="form-row">
    <div class="form-group"><label>טלפון בית</label><input [(ngModel)]="newStudentDraft.phone" placeholder="02-0000000"></div>
    <div class="form-group"><label>נייד אישי</label><input [(ngModel)]="newStudentDraft.personal_phone" placeholder="050-0000000"></div>
  </div>

  <!-- הורים -->
  <div class="reg-section-title">הורים</div>
  <div class="form-row">
    <div class="form-group"><label>שם האב</label><input [(ngModel)]="newStudentDraft.father_name" placeholder="שם האב"></div>
    <div class="form-group"><label>נייד אבא</label><input [(ngModel)]="newStudentDraft.father_phone" placeholder="050-0000000"></div>
    <div class="form-group"><label>ארץ לידה אב</label><input [(ngModel)]="newStudentDraft.father_external" placeholder="ישראל"></div>
  </div>
  <div class="form-row">
    <div class="form-group"><label>שם האם</label><input [(ngModel)]="newStudentDraft.mother_name" placeholder="שם האמא"></div>
    <div class="form-group"><label>נייד אמא</label><input [(ngModel)]="newStudentDraft.mother_phone" placeholder="050-0000000"></div>
    <div class="form-group"><label>ארץ לידה אם</label><input [(ngModel)]="newStudentDraft.mother_external" placeholder="ישראל"></div>
  </div>

  <!-- סטטוס ורישום -->
  <div class="reg-section-title">סטטוס ורישום</div>
  <div class="form-row">
    <div class="form-group"><label>סטטוס</label>
      <select [(ngModel)]="newStudentDraft.marital_status">
        <option value="">רווקה</option>
        <option value="מאורסת">מאורסת</option>
        <option value="נשואה">נשואה</option>
      </select>
    </div>
    <div class="form-group"><label>מס. רישום</label><input [(ngModel)]="newStudentDraft.reg_number" placeholder="מספר רישום"></div>
    <div class="form-group"><label>דמי רישום</label><input [(ngModel)]="newStudentDraft.reg_fee" placeholder="סכום"></div>
    <div class="form-group"><label>א. תשלום רשום</label><input [(ngModel)]="newStudentDraft.payment_confirmed" placeholder="אמצעי תשלום"></div>
  </div>
  <div class="form-group" style="max-width:100%"><label>הערות</label><textarea [(ngModel)]="newStudentDraft.notes" rows="2" placeholder="הערות נוספות"></textarea></div>

  <div *ngIf="addStudentError()" class="alert alert-error" style="margin:0 0 10px;" role="alert">{{ addStudentError() }}</div>
  <button class="btn btn-primary"
    [disabled]="addingStudent() || !newStudentDraft.id_number.trim() || !newStudentDraft.name.trim()"
    [attr.aria-label]="addingStudent() ? 'שומרת תלמידה' : 'הוסף תלמידה'"
    (click)="saveNewStudent()">
    <span *ngIf="addingStudent()" class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
    <ng-container *ngIf="!addingStudent()">הוסף תלמידה</ng-container>
  </button>
</div>

<div *ngIf="activeSection() === 'students'" class="card" style="max-width:560px;">
<div class="section-title"> ייבוא תלמידות מאקסל</div>
<p style="font-size:0.875rem; color:var(--text-muted); margin-bottom:16px; line-height:1.6;">
העלה קובץ Excel עם עמודות: <strong>ת.ז, שם, טלפון, מסלול, שנה, ת. לידה לועזי/עברית, כתובת, מספר בית, עיר</strong><br>
ניתן להעלות מספר קבצים (שנה א + שנה ב). הייבוא ממזג לפי ת.ז בלי לדרוס מידע קיים, ומוסיף פרמטרים חדשים (כמו קוד לטלפון).
</p>

<div class="upload-area"
[class.dragover]="dragging()"
(dragover)="$event.preventDefault(); dragging.set(true)"
(dragleave)="dragging.set(false)"
(drop)="onDrop($event)"
(click)="fileInput.click()">
<div class="upload-icon"></div>
<div class="upload-text">גרור קובץ Excel לכאן או לחץ לבחירה</div>
<div class="upload-hint">.xlsx / .xls</div>
<input #fileInput type="file" accept=".xlsx,.xls" style="display:none" (change)="onFileChange($event)" multiple>
</div>

<div *ngIf="importing()" class="import-status importing">
<span class="loading-dots" role="status" aria-label="ייבוא נתונים"><i></i><i></i><i></i></span>
</div>

<div *ngFor="let r of results()" class="import-status" [class.success]="r.ok" [class.error]="!r.ok">
<span *ngIf="r.ok"> <strong>{{ r.filename }}</strong> — יובאו {{ r.imported }} תלמידות
(תאריך לידה: {{ r.withBirthDate || 0 }}, כתובת: {{ r.withAddress || 0 }}, קוד טלפון: {{ r.withPhoneCode || 0 }})
 · תלמידות עם שדה סיסמה שנקלט: {{ r.withGovPassword === undefined ? 'לא דווח' : r.withGovPassword }}
<span *ngIf="r.mergedExisting"> · מוזגו {{ r.mergedExisting }} תלמידות קיימות</span>
<span *ngIf="r.addedExtraFields"> · נוספו {{ r.addedExtraFields }} פרמטרים נוספים</span>
<span *ngIf="r.skipped">({{ r.skipped }} דולגו)</span>
</span>
<span *ngIf="!r.ok"> <strong>{{ r.filename }}</strong> — {{ r.error }}</span>
</div>

<div *ngIf="totalImported() > 0" class="total-badge">
סה"כ {{ totalImported() }} תלמידות במערכת
</div>
</div>

<div *ngIf="activeSection() === 'students'" class="card" style="max-width:560px; margin-top:20px;">
<div class="section-title">🖨️ ייבוא מכסות הדפסה צבעונית</div>
<p style="font-size:0.875rem; color:var(--text-muted); margin-bottom:16px; line-height:1.6;">
  העלי קובץ Excel עם גיליונות לפי שנה (שנה א / שנה ב) ועמודות: <strong>משפחה, שם, מסלול, כמות, השתמשה</strong>.<br>
  הייבוא מחליף את הנתונים הקיימים לכל גיליון שהועלה.
</p>
<div class="upload-area" (click)="colorPrintFileInput.click()" style="cursor:pointer;">
  <div class="upload-icon">🖨️</div>
  <div class="upload-text">לחצי לבחירת קובץ Excel</div>
  <div class="upload-hint">.xlsx / .xls</div>
  <input #colorPrintFileInput type="file" accept=".xlsx,.xls" style="display:none" (change)="importColorPrints($event)">
</div>
<div *ngIf="colorPrintImporting()" class="import-status importing">
  <span class="loading-dots" role="status"><i></i><i></i><i></i></span>
</div>
<div *ngIf="colorPrintResult()" class="import-status success">
  ✓ יובאו {{ colorPrintResult()!.imported }} שורות מ-{{ colorPrintResult()!.year_groups.join(', ') }}
</div>
<div *ngIf="colorPrintError()" class="import-status error">
  {{ colorPrintError() }}
</div>
</div>

<div *ngIf="activeSection() === 'students' && canEditFamilyLeave()" class="card" style="max-width:760px; margin-top:20px;">
  <div class="section-title">💍 חופשה לחתונה ולאירוסין</div>
  <p class="import-hint">
    היעדרות של תלמידה בתקופה שמוגדרת כאן תיחשב מאושרת ולא תיספר באחוזי ההיעדרות.
    הימים נספרים בימים קלנדריים ביחס לתאריך החתונה או האירוסין שבכרטיס התלמידה.
    במגבלת ימים נספרים ימי היעדרות שונים לפי סדר הופעתם; שדה ריק — כל ימי התקופה מאושרים.
  </p>
  <ng-container *ngFor="let ev of familyLeaveEvents">
    <fieldset class="family-leave-rule">
      <legend>
        <label><input type="checkbox" [(ngModel)]="familyLeave[ev.key].enabled"> {{ ev.label }}</label>
      </legend>
      <div class="period-row period-form" *ngIf="familyLeave[ev.key].enabled">
        <label class="field-label">ימים לפני
          <input type="number" min="0" max="120" class="admin-input" [(ngModel)]="familyLeave[ev.key].days_before">
        </label>
        <label class="field-label" *ngIf="!familyLeave[ev.key].until_wedding">ימים אחרי
          <input type="number" min="0" max="120" class="admin-input" [(ngModel)]="familyLeave[ev.key].days_after">
        </label>
        <label class="field-label" *ngIf="ev.key === 'engagement'">
          <span><input type="checkbox" [(ngModel)]="familyLeave.engagement.until_wedding"> עד החתונה</span>
        </label>
        <label class="field-label">מקסימום ימי היעדרות מאושרים
          <input type="number" min="1" max="120" class="admin-input" placeholder="ללא הגבלה" [(ngModel)]="familyLeave[ev.key].max_days">
        </label>
      </div>
      <p class="import-hint" *ngIf="familyLeave[ev.key].enabled">{{ familyLeaveSummary(ev.key) }}</p>
    </fieldset>
  </ng-container>
  <ng-container *ngFor="let rule of familyLeave.custom; let i = index">
    <fieldset class="family-leave-rule">
      <legend>
        <label><input type="checkbox" [(ngModel)]="rule.enabled"> {{ rule.label }}</label>
        <button type="button" class="btn btn-secondary btn-sm" style="margin-inline-start:8px;" (click)="removeCustomFamilyEvent(i)">הסרה</button>
      </legend>
      <div class="period-row period-form" *ngIf="rule.enabled">
        <label class="field-label">ימים לפני
          <input type="number" min="0" max="120" class="admin-input" [(ngModel)]="rule.days_before">
        </label>
        <label class="field-label" *ngIf="!rule.until_wedding">ימים אחרי
          <input type="number" min="0" max="120" class="admin-input" [(ngModel)]="rule.days_after">
        </label>
        <label class="field-label">
          <span><input type="checkbox" [(ngModel)]="rule.until_wedding"> עד החתונה</span>
        </label>
        <label class="field-label">מקסימום ימי היעדרות מאושרים
          <input type="number" min="1" max="120" class="admin-input" placeholder="ללא הגבלה" [(ngModel)]="rule.max_days">
        </label>
      </div>
      <p class="import-hint" *ngIf="rule.enabled">{{ customFamilyLeaveSummary(rule) }}</p>
    </fieldset>
  </ng-container>
  <div class="period-row period-form" style="margin-bottom:14px;">
    <label class="field-label">סוג חופשה נוסף
      <input type="text" maxlength="40" class="admin-input" placeholder="למשל: לידה" [(ngModel)]="newFamilyEventLabel">
    </label>
    <button type="button" class="btn btn-secondary" [disabled]="!newFamilyEventLabel.trim()" (click)="addCustomFamilyEvent()">הוספת סוג חופשה</button>
  </div>
  <button class="btn btn-primary" type="button" [disabled]="savingFamilyLeave()" (click)="saveFamilyLeave()">
    <span *ngIf="savingFamilyLeave()" class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
    <ng-container *ngIf="!savingFamilyLeave()">שמירת הגדרות</ng-container>
  </button>
  <div *ngIf="familyLeaveMessage()" class="import-status success" role="status">{{ familyLeaveMessage() }}</div>
  <div *ngIf="familyLeaveError()" class="import-status error" role="alert">{{ familyLeaveError() }}</div>
</div>

<div *ngIf="activeSection() === 'students' && canDeleteAllStudents()" class="card admin-card admin-danger-card">
  <div>
    <div class="section-title">פעולות בלתי הפיכות</div>
    <p class="user-help">מחיקת כל התלמידות תמחק גם מסלולים, דרישות ומבחנים. תידרש הקלדת אישור מפורש.</p>
  </div>
  <div *ngIf="resetDbMessage()" class="alert" [class.alert-success]="!resetDbError()" [class.alert-error]="resetDbError()" role="status">
    {{ resetDbMessage() }}
  </div>
  <button class="btn btn-danger" type="button" [disabled]="resettingDb()" (click)="resetDatabase()">
    <span *ngIf="resettingDb()" class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
    <ng-container *ngIf="!resettingDb()">מחיקת כל התלמידות והנתונים</ng-container>
  </button>
</div>

<!-- ניהול סוגי אישורים -->
<div *ngIf="activeSection() === 'approvals'" class="card" style="max-width:760px;">
<app-approval-signers-manager [signers]="approvalSigners()" [approvalTypes]="approvalTypes()" (changed)="loadApprovals()"></app-approval-signers-manager>

<div class="section-title" style="margin-top:28px;"> ניהול סוגי אישורים</div>

<div class="approval-list">
<div *ngFor="let t of approvalTypes()" class="approval-row">
<div class="approval-row-info">
<strong>{{ t.name }}</strong>
<span class="approval-type-badge" [class.single]="t.type === 'single'">
{{ t.type === 'single' ? ' אישור אישי' : ' אישור קבוצתי' }}
</span>
</div>
<div class="approval-row-actions">
<button class="btn btn-secondary" style="font-size:0.78rem; padding:5px 12px;" (click)="editApproval(t)"> עריכה</button>
<button class="btn btn-danger" style="font-size:0.78rem; padding:5px 12px;" (click)="deleteApproval(t.id)"></button>
</div>
</div>
</div>

<div class="approval-form" *ngIf="editingApproval()">
<div class="section-title" style="margin-top:20px;">{{ editingApproval()!.id ? ' עריכת אישור' : ' אישור חדש' }}</div>
<div class="form-group"><label>שם האישור</label><input [(ngModel)]="editingApproval()!.name" placeholder="שם האישור"></div>
<div class="form-group">
<label>סוג</label>
<select [(ngModel)]="editingApproval()!.type">
<option value="regular"> אישור קבוצתי (בחירת תלמידות)</option>
<option value="single"> אישור אישי (מילוי ידני)</option>
</select>
</div>
<div class="form-group">
<label>חתימות בתחתית האישור</label>
<div class="signer-picker">
<label *ngFor="let signer of approvalSigners()" class="signer-option" [class.checked]="isSignerSelected(signer.id)">
<input type="checkbox" [checked]="isSignerSelected(signer.id)" (change)="toggleSigner(signer.id)">
<img *ngIf="signer.image_url" [src]="signer.image_url" alt="">
<span>{{ signer.title }}</span>
<small *ngIf="!signer.image_url" class="signer-no-image">אין תמונה</small>
<small *ngIf="isSignerSelected(signer.id) && editingApproval()!.signer_ids.length > 1" class="signer-order">{{ editingApproval()!.signer_ids.indexOf(signer.id) + 1 }}</small>
</label>
<p *ngIf="!approvalSigners().length" class="signers-hint">אין עדיין חתימות. אפשר להוסיף אותן למעלה, ב"חתימות לאישורים".</p>
</div>
<small class="signers-hint" *ngIf="editingApproval()!.signer_ids.length > 1">החתימות יופיעו לפי סדר הבחירה (המספר ליד כל חתימה).</small>
</div>
<div class="form-group">
<label>בלאנק רקע לאישור</label>
<div class="background-picker">
<div class="background-thumb">
<img [src]="backgroundPreview() || '/blank-background.png'" alt="">
</div>
<div class="background-actions">
<span class="signers-hint">{{ backgroundPreview() ? (pendingBackground() ? 'רקע חדש, יישמר בלחיצה על שמור' : 'רקע מיוחד לאישור הזה') : 'נייר המכתבים הקבוע של הסמינר' }}</span>
<label class="btn btn-secondary file-btn" style="font-size:0.78rem; padding:5px 12px;">
{{ backgroundPreview() ? 'החלפת רקע' : 'העלאת רקע' }}
<input type="file" accept="image/png,image/jpeg,image/webp" (change)="onBackgroundFile($event)" hidden>
</label>
<button *ngIf="backgroundPreview()" type="button" class="btn btn-secondary" style="font-size:0.78rem; padding:5px 12px;" (click)="clearBackground()">חזרה לרקע הקבוע</button>
<span class="signers-hint">מומלץ תמונה בגודל A5 לאורך (148×210 מ"מ).</span>
</div>
</div>
</div>
<div class="form-group">
<label>תבנית טקסט</label>
<div style="font-size:0.72rem; color:var(--text-muted); margin-bottom:6px;" [innerHTML]="varsHint(editingApproval()!.type)"></div>
<textarea [(ngModel)]="editingApproval()!.template" rows="8" style="font-family:monospace; font-size:0.82rem;"></textarea>
</div>
<p *ngIf="approvalSaveError()" class="approval-save-error">{{ approvalSaveError() }}</p>
<div style="display:flex; gap:10px;">
<button class="btn btn-primary" [disabled]="savingApproval()"
        [attr.aria-label]="savingApproval() ? 'שומרת אישור' : 'שמור'" (click)="saveApproval()">
<span *ngIf="savingApproval()" class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
<ng-container *ngIf="!savingApproval()">שמור</ng-container>
</button>
<button class="btn btn-secondary" [disabled]="savingApproval()" (click)="editingApproval.set(null)">ביטול</button>
</div>
</div>

<button *ngIf="!editingApproval()" class="btn btn-secondary" style="margin-top:16px;" (click)="newApproval()"> הוסף סוג אישור</button>
</div>

<!-- ── טאב מורות ── -->
<div *ngIf="activeSection() === 'teachers'" class="teachers-admin">

  <!-- הוספה ידנית -->
  <div class="card" style="max-width:640px; margin-bottom:16px;">
    <div class="section-title">הוספת מורה ידנית</div>
    <div class="teacher-add-form">
      <label class="field-label">שם מלא
        <input [(ngModel)]="newTeacherName" placeholder="שם המורה" class="admin-input">
      </label>
      <label class="field-label">מקצוע
        <input [(ngModel)]="newTeacherSubject" placeholder="מקצוע הוראה (אופציונלי)" class="admin-input">
      </label>
      <div class="field-label">תחום / התמחות
        <app-specialization-picker [options]="specializationOptions()" [(value)]="newTeacherSpecialization"></app-specialization-picker>
        <small class="field-hint">אפשר לבחור כמה תחומים, מתוך רשימת המסלולים הקיימת.</small>
      </div>
      <label class="field-label">מייל
        <input [(ngModel)]="newTeacherEmail" placeholder="מייל (אופציונלי)" class="admin-input">
      </label>
      <label class="field-label">טלפון
        <input [(ngModel)]="newTeacherPhone" placeholder="טלפון (אופציונלי)" class="admin-input">
      </label>
      <label class="field-label">שם משתמש (מחשב)
        <input [(ngModel)]="newTeacherUsername" placeholder="אופציונלי" class="admin-input" autocomplete="off">
      </label>
      <label class="field-label">סיסמא (מחשב)
        <input [(ngModel)]="newTeacherPassword" placeholder="אופציונלי" class="admin-input" autocomplete="off">
      </label>
      <label class="field-label">ת"ז
        <input [(ngModel)]="newTeacherIdNumber" placeholder="אופציונלי" class="admin-input" autocomplete="off">
      </label>
      <button class="btn btn-primary" [disabled]="savingTeacher()"
              [attr.aria-label]="savingTeacher() ? 'שומרת מורה' : 'הוסף מורה'" (click)="createTeacher()">
        <span *ngIf="savingTeacher()" class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
        <ng-container *ngIf="!savingTeacher()">+ הוסף מורה</ng-container>
      </button>
    </div>
    <div *ngIf="teacherMsg()" class="import-status" [class.success]="!teacherMsg()!.startsWith('שגיאה')" [class.error]="teacherMsg()!.startsWith('שגיאה')">
      {{ teacherMsg() }}
    </div>
  </div>

  <!-- ייבוא מאקסל -->
  <div class="card" style="max-width:640px; margin-bottom:16px;">
    <div class="section-title">ייבוא מורות מקובץ Excel</div>
    <p class="import-hint">
      הקובץ צריך לכלול עמודות: <strong>שם</strong> (חובה), <strong>מקצוע</strong>, <strong>התמחות</strong>, <strong>טלפון</strong>, <strong>מייל</strong><br>
      התמחות שאינה מופיעה ברשימת המסלולים תוצג לפני הייבוא כדי לבחור לאיזה מסלול היא שייכת.<br>
      מורות קיימות לא יימחקו — הנתונים ישוחזרו במידה ושונו.
    </p>
    <div class="upload-area"
      [class.dragover]="draggingTeachers()"
      (dragover)="$event.preventDefault(); draggingTeachers.set(true)"
      (dragleave)="draggingTeachers.set(false)"
      (drop)="onDropTeachers($event)"
      (click)="teacherFileInput.click()">
      <div class="upload-icon"></div>
      <div class="upload-text">גרור קובץ Excel לכאן או לחץ לבחירה</div>
      <div class="upload-hint">.xlsx / .xls</div>
      <input #teacherFileInput type="file" accept=".xlsx,.xls" style="display:none" (change)="onTeacherFileChange($event)">
    </div>
    <div *ngIf="importingTeachers()" class="import-status importing">
      <span class="loading-dots" role="status" aria-label="ייבוא מורות"><i></i><i></i><i></i></span>
    </div>
    <div *ngIf="teacherImportResult()" class="import-status success">
      ✓ יובאו {{ teacherImportResult()!.imported }} מורות חדשות
      <span *ngIf="teacherImportResult()!.skipped">({{ teacherImportResult()!.skipped }} קיימות / דולגו)</span>
    </div>
  </div>

  <!-- ייבוא פרטי מחשב למורות -->
  <div class="card" style="max-width:640px; margin-bottom:16px;">
    <div class="section-title">🖥️ ייבוא פרטי מחשב למורות</div>
    <p class="import-hint">
      הקובץ צריך לכלול עמודות: <strong>שם</strong>, <strong>שם משתמש</strong>, <strong>סיסמא</strong>, <strong>תז</strong>, <strong>פלאפון</strong>.<br>
      ניתן להוסיף שורות מחלקה (כגון "אדריכלות:") — הן יידלגו אוטומטית.
    </p>
    <div class="upload-area" (click)="credFileInput.click()" style="cursor:pointer;">
      <div class="upload-icon">🖥️</div>
      <div class="upload-text">לחץ לבחירת קובץ Excel</div>
      <div class="upload-hint">.xlsx / .xls</div>
      <input #credFileInput type="file" accept=".xlsx,.xls" style="display:none" (change)="importTeacherCredentials($event)">
    </div>
    <div *ngIf="importingCreds()" class="import-status importing">
      <span class="loading-dots" role="status"><i></i><i></i><i></i></span>
    </div>
    <div *ngIf="credImportResult()" class="import-status success">
      ✓ יובאו פרטי מחשב ל-{{ credImportResult()!.imported }} מורות
      <span *ngIf="credImportResult()!.skipped"> ({{ credImportResult()!.skipped }} לא זוהו)</span>
    </div>
    <div *ngIf="credImportError()" class="import-status error">{{ credImportError() }}</div>
  </div>

    <div *ngIf="canDeleteAllTeachers()" class="card admin-card admin-danger-card">
      <div>
        <div class="section-title">מחיקת כל המורות</div>
        <p class="user-help">הפעולה תמחק את כל המורות, השיעורים ורישומי הנוכחות שלהן. תידרש הקלדת אישור מפורש.</p>
      </div>
      <div *ngIf="deleteAllTeachersMessage()" class="alert"
           [class.alert-success]="!deleteAllTeachersError()" [class.alert-error]="deleteAllTeachersError()" role="status">
        {{ deleteAllTeachersMessage() }}
      </div>
      <button class="btn btn-danger" type="button" [disabled]="deletingAllTeachers()" (click)="deleteAllTeachers()">
        <span *ngIf="deletingAllTeachers()" class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
        <ng-container *ngIf="!deletingAllTeachers()">מחיקת כל המורות</ng-container>
      </button>
    </div>

</div><!-- /teachers -->

<!-- ── טאב מערכת שעות ── -->
<div *ngIf="activeSection() === 'schedule_admin'" class="teachers-admin">

  <div class="card" style="max-width:640px; margin-bottom:16px;">
    <div class="section-title">שנת לימודים ומערכת שעות</div>
    <p class="import-hint">קבעי את היום האחרון ללימודים. שכפול המערכת והשינויים הקבועים יסתיימו בתאריך זה.</p>
    <div class="period-row period-form">
      <label class="field-label">תאריך סיום שנת הלימודים
        <input type="date" class="admin-input" [(ngModel)]="schoolYearEndDate">
      </label>
      <button class="btn btn-primary" [disabled]="savingSchoolYearEnd()"
              [attr.aria-label]="savingSchoolYearEnd() ? 'שומרת תאריך' : 'שמירת תאריך'" (click)="saveSchoolYearEnd()">
        <span *ngIf="savingSchoolYearEnd()" class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
        <ng-container *ngIf="!savingSchoolYearEnd()">שמירת תאריך</ng-container>
      </button>
    </div>
    <div *ngIf="schoolYearEndMessage()" class="import-status success">{{ schoolYearEndMessage() }}</div>
    <div *ngIf="schoolYearEndError()" class="import-status error">{{ schoolYearEndError() }}</div>
  </div>

  <div *ngIf="auth.user()?.role === 'admin'" class="card room-defaults-card">
    <div class="section-title">חדרי ברירת מחדל למערכות שעות</div>
    <p class="import-hint">השיעורים יקבלו את החדר שהוגדר לכיתה או למסלול ולשנה. אפשר לבחור חדר אחר בכל שיעור.</p>
    <p *ngIf="roomDefaultsLoading()" class="import-hint" role="status" aria-label="טעינת חדרים ומסלולים">
      <span class="loading-dots"><i></i><i></i><i></i></span>
    </p>
    <p *ngIf="roomDefaultsError()" class="import-status error" role="alert">{{ roomDefaultsError() }}</p>
    <p *ngIf="roomDefaultsMessage()" class="import-status success" role="status">{{ roomDefaultsMessage() }}</p>
    <button class="btn btn-secondary" type="button" [disabled]="applyingRoomDefaults() || roomDefaultsLoading()"
            [attr.aria-label]="applyingRoomDefaults() ? 'מעדכנת שיעורים' : 'החלת ברירות המחדל על שיעורים קיימים'"
            (click)="applyRoomDefaultsToExisting()">
      <span *ngIf="applyingRoomDefaults()" class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
      <ng-container *ngIf="!applyingRoomDefaults()">החלת ברירות המחדל על שיעורים קיימים</ng-container>
    </button>
    <div *ngIf="!roomDefaultsLoading()" class="room-defaults-grid">
      <section class="room-default-group">
        <h3>מערכת קודש · לפי כיתה</h3>
        <input class="room-default-search" [ngModel]="classRoomSearch()"
               (ngModelChange)="classRoomSearch.set($event)" placeholder="חיפוש כיתה" aria-label="חיפוש כיתה">
        <div class="room-default-list" role="listbox" aria-label="בחירת כיתה">
          <button *ngFor="let row of filteredRoomDefaultClasses()" type="button" class="room-default-option"
                  [class.selected]="selectedClassRoomKey() === classRoomDefaultKey(row.class_year, row.class_parallel)"
                  [attr.aria-selected]="selectedClassRoomKey() === classRoomDefaultKey(row.class_year, row.class_parallel)"
                  (click)="selectedClassRoomKey.set(classRoomDefaultKey(row.class_year, row.class_parallel))">
            <strong>כיתה {{ row.class_year }}{{ row.class_parallel }}</strong>
            <span>{{ roomDefaultLabel(classRoomDefaultValue(row.class_year, row.class_parallel)) }}</span>
          </button>
          <p *ngIf="!filteredRoomDefaultClasses().length" class="room-default-empty">לא נמצאו כיתות.</p>
        </div>
        <label *ngIf="selectedClassRoom() as row" class="room-default-field">חדר ברירת מחדל
          <select [ngModel]="classRoomDefaultValue(row.class_year, row.class_parallel)"
                  (ngModelChange)="saveSelectedClassRoomDefault($event)"
                  [disabled]="savingRoomDefault() === classRoomDefaultKey(row.class_year, row.class_parallel)">
            <option [ngValue]="null">ללא ברירת מחדל</option>
            <option *ngFor="let room of roomDefaultRooms()" [ngValue]="room.number">{{ room.number }} · {{ room.name }}</option>
          </select>
        </label>
      </section>
      <section class="room-default-group">
        <h3>מערכת מסלולים · לפי מסלול ושנה</h3>
        <input class="room-default-search" [ngModel]="trackRoomSearch()"
               (ngModelChange)="trackRoomSearch.set($event)" placeholder="חיפוש מסלול" aria-label="חיפוש מסלול">
        <div class="room-default-list" role="listbox" aria-label="בחירת מסלול ושנה">
          <button *ngFor="let row of filteredTrackRoomDefaultRows()" type="button" class="room-default-option"
                  [class.selected]="isSelectedTrackRoom(row)"
                  [attr.aria-selected]="isSelectedTrackRoom(row)"
                  (click)="selectTrackRoom(row)">
            <strong>{{ row.track_name }} · שנה {{ row.study_year }}׳ · {{ row.student_count }} תלמידות</strong>
            <span>{{ roomDefaultLabel(trackRoomDefaultValue(row.track_id, row.study_year)) }}</span>
          </button>
          <p *ngIf="!filteredTrackRoomDefaultRows().length" class="room-default-empty">לא נמצאו מסלולים ושנים עם יותר משתי תלמידות.</p>
        </div>
        <label *ngIf="selectedTrackRoom() as row" class="room-default-field">חדר ברירת מחדל
          <select [ngModel]="trackRoomDefaultValue(row.track_id, row.study_year)"
                  (ngModelChange)="saveSelectedTrackRoomDefault($event)"
                  [disabled]="savingRoomDefault() === trackRoomDefaultKey(row.track_id, row.study_year)">
            <option [ngValue]="null">ללא ברירת מחדל</option>
            <option *ngFor="let room of roomDefaultRooms()" [ngValue]="room.number">{{ room.number }} · {{ room.name }}</option>
          </select>
        </label>
      </section>
    </div>
  </div>

  <!-- ניהול שעות שיעורים -->
  <div class="card" style="max-width:640px; margin-bottom:16px;">
    <div class="section-title">ניהול שעות שיעורים</div>
    <p class="import-hint">הגדרת מבנה היום (שיעורים והפסקות). בלוח המערכת בוחרים שיעור מהרשימה.</p>
    <div class="period-row period-form">
      <input class="admin-input" [(ngModel)]="periodDraft.name" placeholder="שם (למשל שיעור ראשון)">
      <input type="time" class="admin-input" [(ngModel)]="periodDraft.start_time">
      <input type="time" class="admin-input" [(ngModel)]="periodDraft.end_time">
      <label class="period-break"><input type="checkbox" [(ngModel)]="periodDraft.is_break"> הפסקה</label>
      <button class="btn btn-primary" (click)="savePeriod()">{{ editingPeriodId() ? 'עדכון' : 'הוספה' }}</button>
      <button class="btn btn-secondary" *ngIf="editingPeriodId()" (click)="resetPeriodDraft()">ביטול</button>
    </div>
    <p *ngIf="periodError()" class="alert alert-error">{{ periodError() }}</p>
    <div *ngIf="!periods().length" class="empty-hint">עדיין לא הוגדרו שעות</div>
    <div *ngFor="let p of periods()" class="period-row" [class.is-break]="p.is_break">
      <span class="period-time">{{ p.start_time }} – {{ p.end_time }}</span>
      <span class="period-name">{{ p.name }}{{ p.is_break ? ' (הפסקה)' : '' }}</span>
      <button class="btn btn-secondary" style="padding:4px 10px" (click)="editPeriod(p)">עריכה</button>
      <button class="btn btn-danger" style="padding:4px 10px" (click)="deletePeriod(p.id)">מחיקה</button>
    </div>
  </div>

  <!-- ייבוא מערכת שעות מאקסל -->
  <div class="card" style="max-width:640px; margin-bottom:16px;">
    <div class="section-title">ייבוא מערכת שעות מקובץ Excel</div>
    <p class="import-hint">
      הקובץ צריך לכלול עמודות: <strong>מורה</strong>, <strong>שנה</strong>, <strong>מקבילה</strong>, <strong>יום</strong>, <strong>שעה התחלה</strong><br>
      עמודות אופציונליות: שעה סיום, מקצוע<br>
      ערכי יום: ראשון / שני / שלישי / רביעי / חמישי<br>
      <strong>אם קיים שיעור באותה מורה+כיתה+יום+שבוע — הוא יתעדכן (לא יימחק).</strong>
    </p>
    <div class="week-picker-row">
      <label class="field-label">שבוע (ראשון בשבוע):
        <input type="date" [(ngModel)]="scheduleImportWeek" class="admin-input" style="width:auto;">
      </label>
    </div>
    <div class="upload-area"
      [class.dragover]="draggingSchedule()"
      [class.disabled]="!scheduleImportWeek"
      (dragover)="$event.preventDefault(); scheduleImportWeek && draggingSchedule.set(true)"
      (dragleave)="draggingSchedule.set(false)"
      (drop)="onDropSchedule($event)"
      (click)="scheduleImportWeek && scheduleFileInput.click()">
      <div class="upload-icon"></div>
      <div class="upload-text" *ngIf="scheduleImportWeek">גרור קובץ Excel לכאן או לחץ לבחירה</div>
      <div class="upload-text" *ngIf="!scheduleImportWeek" style="color:var(--text-muted)">בחרי תחילה שבוע ↑</div>
      <div class="upload-hint">.xlsx / .xls</div>
      <input #scheduleFileInput type="file" accept=".xlsx,.xls" style="display:none" (change)="onScheduleFileChange($event)" [disabled]="!scheduleImportWeek">
    </div>
    <div *ngIf="importingSchedule()" class="import-status importing">
      <span class="loading-dots" role="status" aria-label="ייבוא מערכת שעות"><i></i><i></i><i></i></span>
    </div>
    <div *ngIf="scheduleImportResult()" class="import-status" [class.success]="!scheduleImportResult()!.error" [class.error]="scheduleImportResult()!.error">
      <ng-container *ngIf="!scheduleImportResult()!.error">
        ✓ יובאו {{ scheduleImportResult()!.imported }} שיעורים לשבוע {{ scheduleImportWeek }}
        <span *ngIf="scheduleImportResult()!.skipped">({{ scheduleImportResult()!.skipped }} דולגו)</span>
        <span *ngIf="scheduleImportResult()!.errors?.length" class="import-warnings">
          {{ scheduleImportResult()!.errors?.length }} אזהרות
        </span>
      </ng-container>
      <span *ngIf="scheduleImportResult()!.error">{{ scheduleImportResult()!.error }}</span>
    </div>
    <ul *ngIf="scheduleImportResult()?.errors?.length" class="import-error-list">
      <li *ngFor="let e of scheduleImportResult()!.errors">{{ e }}</li>
    </ul>
  </div>

</div><!-- /schedule_admin -->

<!-- רשימת מורות — בטאב מורות -->
<div *ngIf="activeSection() === 'teachers'" class="teachers-admin" style="margin-top:0">
  <div class="card" style="max-width:640px;">
    <div class="section-title-row">
      <div class="section-title" style="margin-bottom:0">
        רשימת מורות ({{ filteredTeachers().length }}<span *ngIf="teacherQuery().trim()"> מתוך {{ teachers().length }}</span>)
      </div>
      <div style="display:flex; gap:6px;">
        <button class="btn btn-secondary" style="font-size:0.8rem;padding:5px 12px" (click)="checkTeacherSpecializations()"
                title="בדיקה והתאמה של התמחויות שאינן מתאימות לאף מסלול">בדיקת התמחויות</button>
        <button class="btn btn-secondary" style="font-size:0.8rem;padding:5px 12px" (click)="loadTeachers()">רענן</button>
      </div>
    </div>
    <div *ngIf="specializationCheckMsg()" class="import-status" style="margin-bottom:8px"
         [class.success]="!specializationCheckMsg()!.startsWith('שגיאה')" [class.error]="specializationCheckMsg()!.startsWith('שגיאה')">
      {{ specializationCheckMsg() }}
    </div>
    <div class="teacher-search">
      <input [ngModel]="teacherQuery()" (ngModelChange)="teacherQuery.set($event)"
             placeholder="חיפוש לפי שם, תחום, מקצוע, טלפון או מייל..."
             aria-label="חיפוש מורות לפי שם, תחום, מקצוע, טלפון או מייל">
      <button *ngIf="teacherQuery()" type="button" class="btn btn-secondary btn-xs"
              (click)="teacherQuery.set('')">ניקוי</button>
    </div>
    <div *ngIf="!teachers().length" class="empty-hint">אין מורות במערכת עדיין</div>
    <div *ngIf="teachers().length && !filteredTeachers().length" class="empty-hint">לא נמצאו מורות התואמות לחיפוש</div>
    <div class="teacher-list-table">
      <div *ngFor="let t of filteredTeachers()" class="teacher-list-row">
        <ng-container *ngIf="editingTeacherId() !== t.id">
          <div class="teacher-color-dot" [style.background]="teacherColor(t.id)"></div>
          <div class="teacher-list-info">
            <strong>{{ t.name }}</strong>
            <span *ngIf="t.subject" class="teacher-meta">{{ t.subject }}</span>
            <span *ngIf="t.specialization" class="teacher-meta">תחום: {{ t.specialization }}</span>
            <span *ngIf="t.email" class="teacher-meta">{{ t.email }}</span>
            <span *ngIf="t.phone" class="teacher-meta">{{ t.phone }}</span>
            <span *ngIf="t.id_number" class="teacher-meta teacher-id">ת.ז: {{ t.id_number }}</span>
            <span *ngIf="t.teacher_code" class="teacher-meta teacher-code">סיסמה: {{ t.teacher_code }}</span>
          </div>
          <div class="teacher-list-actions">
            <button class="btn btn-secondary btn-xs" (click)="startEditTeacher(t)" title="עריכה">✎</button>
            <button class="btn btn-danger btn-xs" (click)="deleteTeacher(t.id)" title="מחיקה">⌫</button>
          </div>
        </ng-container>
        <ng-container *ngIf="editingTeacherId() === t.id">
          <input [(ngModel)]="editTeacherDraft.name" class="inline-input" placeholder="שם">
          <input [(ngModel)]="editTeacherDraft.subject" class="inline-input" placeholder="מקצוע">
          <app-specialization-picker class="inline-specialization" [options]="specializationOptions()"
                                     [(value)]="editTeacherDraft.specialization"></app-specialization-picker>
          <input [(ngModel)]="editTeacherDraft.email" class="inline-input" placeholder="מייל">
          <input [(ngModel)]="editTeacherDraft.phone" class="inline-input" placeholder="טלפון">
          <input [(ngModel)]="editTeacherDraft.id_number" class="inline-input" placeholder="ת.ז.">
          <input [(ngModel)]="editTeacherDraft.teacher_code" class="inline-input" placeholder="סיסמה">
          <button class="btn btn-primary btn-xs" (click)="saveTeacher(t.id)">שמור</button>
          <button class="btn btn-secondary btn-xs" (click)="editingTeacherId.set(0)">ביטול</button>
        </ng-container>
      </div>
    </div>
  </div>

  <app-specialization-mapper *ngIf="specializationMapper() as mapper"
    [items]="mapper.items" [options]="mapper.options" [busy]="applyingSpecializations()"
    [allowKeep]="mapper.source === 'check'"
    [title]="mapper.source === 'import' ? 'התאמת התמחויות לפני הייבוא' : 'בדיקת התמחויות המורות'"
    [confirmLabel]="mapper.source === 'import' ? 'המשך לייבוא' : 'עדכון המורות'"
    (confirm)="confirmSpecializationMapper($event)" (cancel)="closeSpecializationMapper()">
  </app-specialization-mapper>
</div>
`,
styles: [`
:host { display: block; max-width: 1120px; margin-inline: auto; }
.page-header { padding-bottom: 14px; margin-bottom: 18px; border-bottom: 1px solid var(--border); }
/* פס לשוניות אחד ומסודר במקום כפתורים נפרדים */
.section-tabs {
display: flex; gap: 4px; padding: 6px; margin-bottom: 24px; overflow-x: auto;
background: var(--surface); border: 1px solid var(--border); border-radius: 14px; box-shadow: var(--shadow-xs);
position: sticky; top: 64px; z-index: 5;
}
.section-tab {
flex: 1 0 auto; display: flex; align-items: center; justify-content: center; gap: 8px;
padding: 10px 18px; cursor: pointer; white-space: nowrap;
background: transparent; border: 0; border-radius: 10px;
font: inherit; font-weight: 700; color: var(--text-muted);
transition: background var(--transition), color var(--transition);
}
.section-tab:hover { color: var(--primary); background: var(--primary-light); }
.section-tab.active { background: var(--grad-primary); color: #fff; box-shadow: var(--shadow-primary); }
.tab-icon { font-size: 1.05rem; }
.tab-icon:empty { display: none; }
.users-tab, .user-management { max-width: none; }
.upload-area {
border: 2px dashed var(--border); border-radius: var(--radius); padding: 40px 20px;
text-align: center; cursor: pointer; transition: all var(--transition);
background: var(--surface-2);
&:hover, &.dragover { border-color: var(--primary); background: var(--primary-light); }
}
.upload-icon { font-size: 2.5rem; margin-bottom: 10px; }
.upload-text { font-weight: 700; color: var(--text); margin-bottom: 4px; }
.upload-hint { font-size: 0.78rem; color: var(--text-muted); }

.period-row { display: flex; gap: 8px; align-items: center; padding: 6px 0; flex-wrap: wrap; }
.period-row.is-break { background: #fef9c3; border-radius: 6px; padding: 6px 8px; }
.period-form .admin-input { width: auto; }
.room-defaults-card { max-width: 900px; margin-bottom: 16px; }
.room-defaults-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 20px; }
.room-default-group h3 { margin: 0 0 10px; font-size: .95rem; }
.room-default-search { width: 100%; margin-bottom: 8px; padding: 8px 10px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface); color: var(--text); font: inherit; }
.room-default-list { max-height: 320px; overflow-y: auto; border: 1px solid var(--border); border-radius: var(--radius-sm); }
.room-default-option { display: flex; width: 100%; justify-content: space-between; align-items: center; gap: 10px; padding: 8px 10px; border: 0; border-bottom: 1px solid var(--border); background: var(--surface); color: var(--text); text-align: right; cursor: pointer; font: inherit; }
.room-default-option:last-of-type { border-bottom: 0; }
.room-default-option:hover, .room-default-option.selected { background: var(--primary-light); }
.room-default-option.selected { box-shadow: inset -3px 0 var(--primary); }
.room-default-option strong { font-size: .84rem; }
.room-default-option span { overflow: hidden; color: var(--text-muted); font-size: .78rem; text-overflow: ellipsis; white-space: nowrap; }
.room-default-empty { margin: 0; padding: 12px; color: var(--text-muted); font-size: .82rem; }
.period-time { font-weight: 600; min-width: 110px; direction: ltr; text-align: right; }
.period-name { flex: 1; }
.period-break { display: flex; gap: 4px; align-items: center; }
.import-status {
margin-top: 12px; padding: 12px 16px; border-radius: var(--radius-sm);
font-size: 0.875rem; display: flex; align-items: center; gap: 8px;
&.importing { background: var(--primary-light); color: var(--primary); border: 1px solid var(--border-focus); }
&.success { background: #f0fdf4; color: #166534; border: 1px solid #bbf7d0; }
&.error { background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }
}
.total-badge {
margin-top: 16px; padding: 10px 16px; background: var(--primary-light);
border-radius: var(--radius-sm); font-weight: 700; color: var(--primary);
font-size: 0.875rem; text-align: center;
}
.approval-list { display: flex; flex-direction: column; gap: 8px; }
.approval-row {
display: flex; align-items: center; justify-content: space-between;
padding: 12px 14px; border: 1.5px solid var(--border); border-radius: var(--radius-sm);
}
.approval-row-info { display: flex; align-items: center; gap: 10px; }
.approval-row-info strong { font-size: 0.9rem; }
.approval-type-badge {
font-size: 0.72rem; padding: 2px 8px; border-radius: 20px;
background: var(--primary-light); color: var(--primary); font-weight: 600;
&.single { background: #fdf4ff; color: #0891b2; }
}
.approval-row-actions { display: flex; gap: 6px; }
.approval-form { margin-top: 4px; }
.approval-save-error { color: #991b1b; margin-bottom: 10px; }
code { background: var(--surface-3); padding: 1px 5px; border-radius: 4px; font-size: 0.78rem; }
.user-management { max-width: 1000px; margin-bottom: 24px; }
.users-tab { display: flex; flex-direction: column; gap: 16px; max-width: 1000px; }
.admin-card { margin-bottom: 0; }
.btn-sm { padding: 5px 10px; font-size: 0.78rem; }
.user-row-actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.danger-zone {
margin: 0 0 16px;
padding: 14px;
border: 1.5px solid #fecaca;
border-radius: var(--radius-sm);
background: #fff1f2;
display: grid;
gap: 8px;
}
.danger-title { font-weight: 800; color: #9f1239; }
.danger-zone p { margin: 0; color: #881337; font-size: 0.85rem; }
.danger-result { font-weight: 700; color: #9f1239; }
.user-help { color: var(--text-muted); font-size: 0.85rem; margin: -4px 0 14px; }
.teacher-search { display: flex; gap: 8px; align-items: center; margin: 12px 0; }
.teacher-search input {
  flex: 1; min-width: 0; padding: 9px 12px; border: 1.5px solid var(--border);
  border-radius: var(--radius-sm); background: var(--surface); color: var(--text); font: inherit;
}
.teacher-search input:focus { outline: none; border-color: var(--primary); }
.user-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 10px; align-items: center; }
.user-form input, .user-form select, .user-row select {
padding: 10px 14px; border: 1.5px solid var(--border); border-radius: var(--radius-sm);
font-size: 0.93rem; font-family: inherit; direction: rtl; background: var(--surface); color: var(--text);
transition: border-color var(--transition), box-shadow var(--transition);
}
.user-form input:focus, .user-form select:focus, .user-row select:focus {
outline: none; border-color: var(--primary); box-shadow: 0 0 0 3px var(--primary-glow);
}
.user-form input::placeholder { color: var(--text-light); }
.user-list { display: grid; gap: 10px; margin-top: 20px; }
.user-row { display: flex; align-items: center; gap: 12px; padding: 12px 16px; background: var(--bg); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.user-info { display: grid; flex: 1; gap: 3px; }
.user-info span { color: var(--text-muted); font-size: 0.78rem; }
.coordinator-track-badge { background: var(--primary-light); color: var(--primary); padding: 1px 7px; border-radius: 10px; font-size: 0.72rem; font-weight: 700; }
.user-row select { max-width: 180px; }
.user-error { margin-top: 12px; margin-bottom: 0; }
.set-password {
max-width: 520px; margin: 16px 0 4px; padding: 22px 24px; background: var(--surface);
border: 1px solid var(--border); border-radius: 16px; box-shadow: 0 12px 32px rgba(15, 23, 42, 0.08);
}
.set-password-heading { display: flex; align-items: center; gap: 12px; margin-bottom: 20px; }
.password-lock-icon {
width: 42px; height: 42px; display: grid; place-items: center; flex: 0 0 auto; border-radius: 13px;
background: var(--primary-light); color: var(--primary); font-size: 1.25rem;
}
.set-password-heading h3 { margin: 0 0 4px; color: var(--text); font-size: 1.05rem; }
.set-password-heading p { margin: 0; color: var(--text-muted); font-size: 0.84rem; }
.password-label { display: block; margin-bottom: 7px; color: var(--text); font-size: 0.88rem; font-weight: 700; }
.password-input-wrap { position: relative; }
.password-input-wrap input {
width: 100%; min-height: 48px; padding: 11px 48px 11px 14px; direction: ltr; text-align: left;
border: 1.5px solid var(--border); border-radius: 10px; background: var(--bg); color: var(--text);
font: inherit; font-size: 0.98rem; letter-spacing: 0.025em; transition: border-color var(--transition), box-shadow var(--transition), background var(--transition);
}
.password-input-wrap input::placeholder { color: var(--text-light); letter-spacing: 0; }
.password-input-wrap input:focus { outline: none; border-color: var(--primary); background: var(--surface); box-shadow: 0 0 0 4px var(--primary-glow); }
.password-visibility {
position: absolute; top: 50%; right: 8px; transform: translateY(-50%); width: 34px; height: 34px;
display: grid; place-items: center; padding: 0; border: 0; border-radius: 8px; background: transparent;
color: var(--text-muted); cursor: pointer; transition: color var(--transition), background var(--transition);
}
.password-visibility:hover { color: var(--primary); background: var(--primary-light); }
.password-visibility:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
.password-visibility svg { width: 19px; height: 19px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.password-hint { display: flex; align-items: center; gap: 7px; margin-top: 9px; color: var(--text-muted); font-size: 0.79rem; }
.password-hint-mark { width: 17px; height: 17px; display: grid; place-items: center; border-radius: 50%; background: var(--surface-3); font-size: 0.7rem; font-weight: 800; }
.password-hint.password-ready { color: #15803d; }
.password-ready .password-hint-mark { background: #dcfce7; }
.password-count { margin-inline-start: auto; color: var(--text-light); direction: ltr; font-variant-numeric: tabular-nums; }
.password-actions { display: flex; flex-wrap: wrap; gap: 9px; margin-top: 19px; }
.temp-password { direction: ltr; display: inline-block; font-size: 1.1rem; font-weight: 800; letter-spacing: 1px; background: var(--surface); padding: 2px 10px; border-radius: 6px; user-select: all; }
@media (max-width: 640px) {
.user-row { align-items: stretch; flex-direction: column; }
.user-row select { max-width: none; }
.set-password { padding: 18px; }
.password-actions { flex-direction: column; }
.password-actions .btn { width: 100%; }
}

/* Teachers tab */
.teachers-admin { max-width: 640px; }
.family-leave-rule { border: 1.5px solid var(--border); border-radius: 10px; padding: 10px 14px; margin: 0 0 14px; }
.family-leave-rule legend { font-weight: 700; padding: 0 6px; }
.import-hint { font-size: 0.82rem; color: var(--text-muted); margin-bottom: 14px; line-height: 1.7; }
/* Registration form */
.reg-section-title {
  font-size: 0.72rem; font-weight: 800; letter-spacing: 0.7px; text-transform: uppercase;
  color: var(--primary); margin: 16px 0 8px; padding-bottom: 4px;
  border-bottom: 2px solid var(--primary-light);
}
.check-field { display: flex; align-items: center; height: 38px; }
.checkbox-label { display: flex; align-items: center; gap: 8px; cursor: pointer; font-size: 0.9rem; font-weight: 600; color: var(--text);
  input[type=checkbox] { width: 18px; height: 18px; cursor: pointer; accent-color: var(--primary); }
}
.teacher-add-form { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; align-items: flex-end; }
@media (max-width: 700px) { .teacher-add-form { grid-template-columns: 1fr; } }
.field-label { font-size: 0.82rem; font-weight: 700; color: var(--text-muted); display: grid; gap: 5px; }
.admin-input { border: 1.5px solid var(--border); border-radius: 8px; padding: 9px 12px;
  font: inherit; font-size: 0.9rem; background: var(--surface-2);
  &:focus { outline: none; border-color: var(--primary); } }
.week-picker-row { margin-bottom: 12px; }
.upload-area.disabled { opacity: 0.5; cursor: not-allowed; }
.import-warnings { color: #d97706; font-weight: 700; margin-inline-start: 8px; }
.import-error-list { font-size: 0.8rem; color: #b91c1c; margin: 6px 0 0 0; padding-inline-start: 18px;
  li { margin-bottom: 2px; } }
.section-title-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
.empty-hint { color: var(--text-muted); font-size: 0.85rem; padding: 16px 0; text-align: center; }
.teacher-list-table { display: flex; flex-direction: column; gap: 6px; }
.teacher-list-row { display: flex; align-items: center; gap: 10px; padding: 9px 12px;
  background: var(--bg); border: 1px solid var(--border); border-radius: var(--radius-sm); }
.teacher-color-dot { width: 12px; height: 12px; border-radius: 50%; flex-shrink: 0; }
.teacher-list-info { flex: 1; display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
  strong { font-size: 0.9rem; }
  .teacher-meta { font-size: 0.78rem; color: var(--text-muted); }
  .teacher-id { background: var(--surface-2); padding: 1px 6px; border-radius: 4px; }
  .teacher-code { background: #fef3c7; color: #92400e; padding: 1px 6px; border-radius: 4px; font-weight: 700; }
}
.teacher-list-actions { display: flex; gap: 5px; }
.btn-xs { padding: 4px 9px; font-size: 0.78rem; }
.inline-specialization { flex-basis: 100%; }
.inline-input { border: 1.5px solid var(--border); border-radius: 6px; padding: 5px 8px;
  font: inherit; font-size: 0.85rem; flex: 1; min-width: 80px;
  &:focus { outline: none; border-color: var(--primary); } }
.modal-backdrop {
  position: fixed; inset: 0; z-index: 900; background: rgba(0,0,0,.4);
  display: flex; align-items: center; justify-content: center;
}
.modal-card {
  background: var(--surface); border-radius: var(--radius); padding: 24px;
  width: min(420px, 95vw); box-shadow: 0 16px 40px rgba(0,0,0,.25);
  display: flex; flex-direction: column; gap: 12px;
}
.modal-card .form-group select { width: 100%; padding: 10px 14px; border: 1.5px solid var(--border); border-radius: var(--radius-sm); font: inherit; font-size: 0.93rem; direction: rtl; background: var(--surface); color: var(--text); }
.modal-title { font-size: 1rem; font-weight: 800; color: var(--primary); margin-bottom: 4px; }
.modal-actions { display: flex; gap: 8px; }
.confirmation-backdrop { z-index: 910; padding: 16px; background: rgba(15, 23, 42, .58); }
.confirmation-card { align-items: stretch; text-align: center; border: 1px solid #f1c8c8;
  animation: confirmation-enter 160ms ease-out; }
.confirmation-icon { align-self: center; display: grid; place-items: center; width: 48px; height: 48px;
  border-radius: 50%; background: #fff0f0; color: #b42318; font-size: 1.7rem; font-weight: 900; }
.confirmation-card .modal-title { margin: 0; color: #a32626; font-size: 1.15rem; }
.confirmation-description, .confirmation-instruction { margin: 0; color: var(--text-muted); line-height: 1.5; }
.confirmation-phrase { padding: 10px 12px; border: 1px dashed #d88b8b; border-radius: 8px;
  background: #fff7f7; color: #8f1d1d; font-size: 1rem; }
.confirmation-input { width: 100%; padding: 11px 12px; border: 1.5px solid var(--border);
  border-radius: 8px; background: var(--surface-2); color: var(--text); font: inherit; text-align: center; }
.confirmation-input:focus { outline: none; border-color: #c44747; box-shadow: 0 0 0 3px rgba(196, 71, 71, .12); }
.confirmation-actions { justify-content: center; flex-wrap: wrap; }
.confirmation-actions .btn-danger:disabled { opacity: .5; cursor: not-allowed; }
.permissions-page-card { overflow: hidden; padding: 0; }
.permissions-heading { display: flex; align-items: center; gap: 14px; padding: 22px 24px 12px; }
.permissions-heading-icon { display: grid; place-items: center; flex: 0 0 46px; height: 46px;
  border-radius: 14px; background: var(--primary-light); color: var(--primary); font-size: 1.4rem; font-weight: 900; }
.permission-key { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px;
  margin: 12px 24px 20px; padding: 14px; border: 1px solid var(--border); border-radius: 12px;
  background: var(--surface-2); font-size: .86rem; }
.permission-key-note { grid-column: 1 / -1; margin: 0; font-size: .8rem; }
.role-create-panel { display: flex; align-items: center; justify-content: space-between; gap: 16px;
  margin: 0 24px 18px; padding: 16px; border: 1px dashed var(--border); border-radius: 12px; }
.role-create-row { display: flex; gap: 8px; width: min(480px, 60%); }
.permission-role-panel { padding: 20px 24px 24px; border-top: 1px solid var(--border); background: var(--surface-2); }
.role-select-label { display: grid; gap: 7px; width: min(420px, 100%); font-weight: 700; }
.role-select-label select { min-height: 44px; padding: 9px 12px; border: 1px solid var(--border);
  border-radius: 10px; background: var(--surface); color: var(--text); font: inherit; }
.permission-summary { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin: 16px 0; }
.permission-summary > div { display: grid; gap: 4px; padding: 13px 15px; border: 1px solid var(--border); border-radius: 10px; }
.admin-role-notice { margin: 14px 0; padding: 12px 14px; border-radius: 10px; background: var(--primary-light); }
.permission-presets { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin: 18px 0 14px; }
.permission-presets > span { margin-inline-end: 4px; color: var(--text-muted); font-size: .88rem; }
.permission-preset { padding: 8px 12px; border: 1px solid var(--border); border-radius: 9px;
  background: var(--surface); color: var(--primary); font: inherit; font-size: .85rem; font-weight: 700; cursor: pointer; }
.permission-preset-muted { color: var(--text-muted); }
.permission-groups { display: grid; gap: 14px; }
.permission-group { overflow: hidden; border: 1px solid var(--border); border-radius: 13px; background: var(--surface); }
.permission-group h3 { margin: 0; padding: 12px 16px; background: var(--primary-light); color: var(--primary); font-size: .96rem; }
.permission-feature { display: grid; grid-template-columns: minmax(220px, 1fr) minmax(390px, 1.4fr);
  align-items: center; gap: 16px; padding: 13px 16px; border-top: 1px solid var(--border); }
.permission-feature-info { display: grid; gap: 4px; }
.permission-feature-actions { display: grid; grid-template-columns: repeat(4, minmax(78px, 1fr)); gap: 7px; }
.permission-choice { display: flex; align-items: center; justify-content: center; gap: 6px; min-height: 36px;
  padding: 5px 7px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface-2);
  color: var(--text-muted); font-size: .78rem; cursor: pointer; user-select: none; }
.permission-choice input { position: absolute; width: 1px; height: 1px; opacity: 0; }
.permission-choice:focus-within { outline: 2px solid var(--primary); outline-offset: 2px; }
.permission-choice-allowed { border-color: #b6dfc3; background: #effaf3; color: #21643b; }
.permission-choice-disabled { opacity: .62; cursor: not-allowed; }
.permission-choice-mark { font-weight: 900; }
.permission-not-supported { display: grid; place-items: center; color: var(--text-muted); }
.permissions-save-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 16px; padding-top: 13px; border-top: 1px solid var(--border); }
@media (max-width: 760px) {
  .permission-key { grid-template-columns: repeat(2, minmax(0, 1fr)); margin-inline: 14px; }
  .permissions-heading { padding-inline: 14px; }
  .role-create-panel { align-items: stretch; flex-direction: column; margin-inline: 14px; }
  .role-create-row { width: 100%; }
  .permission-role-panel { padding: 16px 14px 20px; }
  .permission-summary { grid-template-columns: 1fr; gap: 8px; }
  .permission-feature { grid-template-columns: 1fr; gap: 10px; }
  .permission-feature-actions { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .permission-choice { flex-direction: column; gap: 3px; min-height: 54px; }
}
@keyframes confirmation-enter { from { opacity: 0; transform: translateY(8px) scale(.98); } to { opacity: 1; transform: none; } }
`]
})
export class AdminComponent {
dragging = signal(false);
importing = signal(false);
results = signal<{
filename: string;
ok: boolean;
imported?: number;
skipped?: number;
withBirthDate?: number;
withAddress?: number;
withPhoneCode?: number;
withGovPassword?: number;
mergedExisting?: number;
addedExtraFields?: number;
error?: string;
}[]>([]);
totalImported = signal(0);
colorPrintImporting = signal(false);
colorPrintResult = signal<{ imported: number; year_groups: string[] } | null>(null);
colorPrintError = signal('');
approvalTypes = signal<any[]>([]);
editingApproval = signal<any | null>(null);
users = signal<UserAccount[]>([]);
permissionConfig = signal<PermissionsConfiguration | null>(null);
selectedPermissionRole = signal('');
newRoleName = signal('');
permissionsError = signal('');
permissionsMessage = signal('');
savingRole = signal(false);
permissionsDirty = signal(false);
userError = signal('');
resetResult = signal<{ name: string; password: string } | null>(null);
passwordMessage = signal('');
savingPassword = signal(false);
newUser: { name: string; email: string; password: string; role: UserRole } = {
name: '', email: '', password: '', role: 'laborant'
};
approvalSaveError = signal('');
savingApproval = signal(false);
approvalSigners = signal<ApprovalSigner[]>([]);
// רקע שנבחר בטופס ועוד לא נשמר: קובץ חדש, או null = הסרת הרקע ומעבר לרקע הקבוע
pendingBackground = signal<File | null | undefined>(undefined);
pendingBackgroundUrl = signal<string | null>(null);
section = signal<AdminSection | null>(null);
resettingDb = signal(false);
resetDbMessage = signal('');
resetDbError = signal(false);
deletingAllTeachers = signal(false);
deleteAllTeachersMessage = signal('');
deleteAllTeachersError = signal(false);
typedConfirmation = signal<{ expected: string; description: string; action: () => void; confirmLabel: string } | null>(null);
typedConfirmationInput = signal('');

// ── הוספת תלמידה ידנית ──
addingStudent = signal(false);
addStudentError = signal('');
promoting = signal(false);
promotionError = signal('');
promotionMessage = signal('');
canUndoPromotion = signal(false);
undoingPromotion = signal(false);
newStudentDraft = {
  id_number: '', name: '', first_name: '', nickname: '', phone: '', track: '', year: '', parallel: '',
  address: '', house_number: '', city: '', zip: '', birth_date: '', birth_date_hebrew: '', birth_country: '',
  personal_phone: '', father_name: '', father_phone: '', father_external: '',
  mother_name: '', mother_phone: '', mother_external: '',
  specialization1: '', specialization2: '', option_b: '', teaching: false, practice_teaching: false,
  marital_status: 'רווקה', reg_number: '', reg_fee: '', payment_confirmed: '', notes: '', fake_id: ''
};

canAddStudent() {
  return this.auth.hasPermission('students', 'create');
}

canPromoteStudents() {
  return this.auth.hasPermission('students', 'create') && this.auth.hasPermission('students', 'edit');
}

canDeleteAllStudents() {
  return this.auth.hasPermission('students', 'delete');
}

canDeleteAllTeachers() {
  return this.auth.hasPermission('teachers', 'delete');
}

openSection(section: AdminSection) {
  this.section.set(section);
  if (section === 'students') this.loadPromotionUndoStatus();
}

loadPromotionUndoStatus() {
  this.promotionError.set('');
  this.api.getStudentYearPromotionStatus().subscribe({
    next: result => this.canUndoPromotion.set(result.can_undo),
    error: error => this.promotionError.set(error.error?.error || 'טעינת מצב העלאת השנה נכשלה')
  });
}

requestYearPromotion() {
  this.promotionError.set('');
  this.promotionMessage.set('');
  this.requestTypedConfirmation(
    'אני מאשרת לעלות שנה',
    'הפעולה תעביר עולה לשנה א׳ לשנה א׳, שנה א׳ לשנה ב׳, שנה ב׳ לשנה ג׳ ללא מקבילה, ושנה ג׳ לבוגרות. המקבילות יישמרו עד המעבר לשנה ג׳.',
    () => {
      this.promoting.set(true);
      this.api.promoteStudentYears('אני מאשרת לעלות שנה').subscribe({
        next: result => {
          this.promoting.set(false);
          this.promotionMessage.set(`העלאת השנה הושלמה. עודכנו ${result.updated} תלמידות, מתוכן ${result.graduated} עברו לבוגרות.`);
          this.canUndoPromotion.set(result.can_undo);
        },
        error: error => {
          this.promoting.set(false);
          this.promotionError.set(error.error?.error || 'העלאת השנה נכשלה');
        }
      });
    },
    'אישור והעלאת שנה'
  );
}

undoYearPromotion() {
  this.promotionError.set('');
  this.promotionMessage.set('');
  this.undoingPromotion.set(true);
  this.api.undoStudentYearPromotion().subscribe({
    next: result => {
      this.undoingPromotion.set(false);
      this.canUndoPromotion.set(false);
      this.promotionMessage.set(`העלאת השנה בוטלה. ${result.updated} תלמידות הוחזרו לשנה הקודמת.`);
    },
    error: error => {
      this.undoingPromotion.set(false);
      this.promotionError.set(error.error?.error || 'ביטול העלאת השנה נכשל');
    }
  });
}

saveNewStudent() {
  const d = this.newStudentDraft;
  if (!d.id_number.trim() || !d.name.trim()) return;
  this.addingStudent.set(true);
  this.addStudentError.set('');

  // בניית שם מלא: שם משפחה + שם פרטי
  const fullName = [d.name.trim(), d.first_name.trim()].filter(Boolean).join(' ');

  // שדות נוספים ל-extra_data
  const extraData: Record<string, string> = {};
  const addExtra = (key: string, val: string) => { if (val.trim()) extraData[key] = val.trim(); };
  addExtra('שם פרטי', d.first_name);
  addExtra('שם משפחה', d.name);
  addExtra('שם חיבה', d.nickname);
  addExtra('ארץ לידה', d.birth_country);
  addExtra('מספר בית', d.house_number);
  addExtra('עיר', d.city);
  addExtra('מיקוד', d.zip);
  addExtra('שם האב', d.father_name);
  addExtra('נייד אבא', d.father_phone);
  addExtra('אבא חוץ', d.father_external);
  addExtra('שם האם', d.mother_name);
  addExtra('נייד אמא', d.mother_phone);
  addExtra('ארץ לידה אם', d.mother_external);
  addExtra('התמחות 1', d.specialization1);
  addExtra('התמחות 2', d.specialization2);
  addExtra('אופציה ב', String(d.option_b || ''));
  if (d.teaching) extraData['הוראה'] = 'כן';
  if (d.practice_teaching) extraData['פרח'] = 'כן';
  addExtra('מס. רישום', d.reg_number);
  addExtra('דמי רישום', d.reg_fee);
  addExtra('א. תשלום רשום', d.payment_confirmed);
  addExtra('הערות', d.notes);
  addExtra('זהות פקטיבי', d.fake_id);

  this.api.createStudent({
    id_number: d.id_number.trim(),
    name: fullName,
    first_name: d.first_name.trim() || undefined,
    family_name: d.name.trim() || undefined,
    phone: d.phone.trim() || undefined,
    track: d.track.trim() || undefined,
    year: d.year.trim() || undefined,
    parallel: d.parallel.trim() || undefined,
    address: d.address.trim() || undefined,
    birth_date: d.birth_date.trim() || undefined,
    birth_date_hebrew: d.birth_date_hebrew.trim() || undefined,
  }).subscribe({
    next: (res) => {
      // עדכון extra_data, personal_phone, marital_status בנפרד
      if (Object.keys(extraData).length || d.personal_phone || d.marital_status) {
        const payload: any = { name: fullName };
        if (d.personal_phone) payload.personal_phone = d.personal_phone.trim();
        if (d.marital_status) payload.marital_status = d.marital_status;
        if (Object.keys(extraData).length) payload.extra_data = extraData;
        this.api.updateStudent(res.id_number, payload).subscribe();
      }
      this.addingStudent.set(false);
      const emptyDraft = {
        id_number: '', name: '', first_name: '', nickname: '', phone: '', track: '', year: '', parallel: '',
        address: '', house_number: '', city: '', zip: '', birth_date: '', birth_date_hebrew: '', birth_country: '',
        personal_phone: '', father_name: '', father_phone: '', father_external: '',
        mother_name: '', mother_phone: '', mother_external: '',
        specialization1: '', specialization2: '', option_b: '', teaching: false, practice_teaching: false,
        marital_status: 'רווקה', reg_number: '', reg_fee: '', payment_confirmed: '', notes: '', fake_id: ''
      };
      this.newStudentDraft = emptyDraft;
      this.loadTotal();
      this.addStudentError.set('✓ התלמידה נוספה בהצלחה');
    },
    error: (e) => {
      this.addingStudent.set(false);
      this.addStudentError.set(e.error?.error || 'לא ניתן להוסיף תלמידה');
    }
  });
}

constructor(private http: HttpClient, private api: ApiService, public auth: AuthService) {
this.loadTotal();
this.loadApprovals();
if (auth.user()?.role === 'admin') {
  this.loadUsers();
  this.loadPermissionConfig();
}
this.loadTeachers();
this.loadPeriods();
this.loadSchoolYearEnd();
if (auth.user()?.role === 'admin') this.loadRoomDefaults();
if (this.canEditFamilyLeave()) this.loadFamilyLeave();
}

canEditFamilyLeave() {
  const role = this.auth.user()?.role;
  return role === 'admin' || role === 'secretary';
}

loadFamilyLeave() {
  this.http.get<FamilyLeaveSettings>('/api/attendance/family-leave-settings').subscribe({
    next: settings => this.familyLeave = settings,
    error: () => this.familyLeaveError.set('טעינת הגדרות החופשה נכשלה')
  });
}

familyLeaveSummary(key: FamilyLeaveEvent): string {
  const rule = this.familyLeave[key];
  const event = key === 'wedding' ? 'החתונה' : 'האירוסין';
  const before = Number(rule.days_before) || 0;
  const start = before ? `${before} ימים לפני ${event}` : `יום ${event}`;
  const end = rule.until_wedding ? 'יום החתונה' : `${Number(rule.days_after) || 0} ימים אחרי ${event}`;
  const limit = rule.max_days ? `עד ${rule.max_days} ימי היעדרות מאושרים` : 'כל ימי ההיעדרות מאושרים';
  return `${before ? 'מ־' : 'מ'}${start} ועד ${end} — ${limit}.`;
}

addCustomFamilyEvent() {
  const label = this.newFamilyEventLabel.trim();
  if (!label) return;
  this.familyLeave.custom = [...this.familyLeave.custom, {
    id: 'custom_' + Date.now().toString(36),
    label,
    enabled: true,
    days_before: 0,
    days_after: 0,
    until_wedding: false,
    max_days: null,
  }];
  this.newFamilyEventLabel = '';
}

removeCustomFamilyEvent(index: number) {
  this.familyLeave.custom = this.familyLeave.custom.filter((_, i) => i !== index);
}

customFamilyLeaveSummary(rule: CustomFamilyLeaveRule): string {
  const before = Number(rule.days_before) || 0;
  const start = before ? `${before} ימים לפני ${rule.label}` : `יום ${rule.label}`;
  const end = rule.until_wedding ? 'יום החתונה' : `${Number(rule.days_after) || 0} ימים אחרי ${rule.label}`;
  const limit = rule.max_days ? `עד ${rule.max_days} ימי היעדרות מאושרים` : 'כל ימי ההיעדרות מאושרים';
  return `מ־${start} ועד ${end} — ${limit}.`;
}

saveFamilyLeave() {
  if (this.savingFamilyLeave()) return;
  this.savingFamilyLeave.set(true);
  this.familyLeaveMessage.set('');
  this.familyLeaveError.set('');
  this.http.put<FamilyLeaveSettings>('/api/attendance/family-leave-settings', this.familyLeave).subscribe({
    next: settings => {
      this.familyLeave = settings;
      this.savingFamilyLeave.set(false);
      this.familyLeaveMessage.set('ההגדרות נשמרו');
    },
    error: error => {
      this.savingFamilyLeave.set(false);
      this.familyLeaveError.set(error.error?.error || 'שמירת ההגדרות נכשלה');
    }
  });
}

loadSchoolYearEnd() {
  this.api.getScheduleYearEnd().subscribe({
    next: result => this.schoolYearEndDate = result.through_date,
    error: () => {}
  });
}

loadRoomDefaults() {
  this.roomDefaultsLoading.set(true);
  this.roomDefaultsError.set('');
  this.api.getScheduleRoomDefaults().subscribe({
    next: result => {
      this.roomDefaultRooms.set(result.rooms);
      this.roomDefaultClasses.set(result.classes);
      this.roomDefaultTracks.set(result.tracks);
      if (!result.classes.some(item => this.classRoomDefaultKey(item.class_year, item.class_parallel) === this.selectedClassRoomKey())) {
        const firstClass = result.classes[0];
        this.selectedClassRoomKey.set(firstClass ? this.classRoomDefaultKey(firstClass.class_year, firstClass.class_parallel) : '');
      }
      const eligibleTrackRows = result.tracks.flatMap(track => track.years
        .filter(year => year.student_count > 2)
        .map(year => ({ track_id: track.id, study_year: year.year })));
      if (!eligibleTrackRows.some(item => item.track_id === this.selectedRoomDefaultTrackId() &&
          item.study_year === this.selectedRoomDefaultStudyYear())) {
        this.selectedRoomDefaultTrackId.set(eligibleTrackRows[0]?.track_id ?? null);
        this.selectedRoomDefaultStudyYear.set(eligibleTrackRows[0]?.study_year ?? 'ה');
      }
      this.classRoomDefaults.set(Object.fromEntries(result.class_defaults.map(item => [
        this.classRoomDefaultKey(item.class_year, item.class_parallel), item.room_number
      ])));
      this.trackRoomDefaults.set(Object.fromEntries(result.track_defaults.map(item => [
        this.trackRoomDefaultKey(item.track_id, item.study_year), item.room_number
      ])));
      this.roomDefaultsLoading.set(false);
    },
    error: error => {
      this.roomDefaultsLoading.set(false);
      this.roomDefaultsError.set(error.error?.error || 'טעינת ברירות המחדל לחדרים נכשלה');
    }
  });
}

classRoomDefaultKey(classYear: string, classParallel: string) {
  return `${classYear}_${classParallel}`;
}

trackRoomDefaultKey(trackId: number, studyYear: string) {
  return `${trackId}_${studyYear}`;
}

classRoomDefaultValue(classYear: string, classParallel: string) {
  return this.classRoomDefaults()[this.classRoomDefaultKey(classYear, classParallel)] || null;
}

selectedClassRoom() {
  return this.roomDefaultClasses().find(item =>
    this.classRoomDefaultKey(item.class_year, item.class_parallel) === this.selectedClassRoomKey()
  ) || null;
}

filteredRoomDefaultClasses() {
  const query = this.classRoomSearch().trim().toLocaleLowerCase('he');
  return this.roomDefaultClasses().filter(row =>
    `כיתה ${row.class_year}${row.class_parallel}`.toLocaleLowerCase('he').includes(query)
  );
}

roomDefaultLabel(roomNumber: string | null) {
  if (!roomNumber) return 'ללא חדר';
  const room = this.roomDefaultRooms().find(item => item.number === roomNumber);
  return room ? `${room.number} · ${room.name}` : `חדר ${roomNumber}`;
}

trackRoomDefaultValue(trackId: number, studyYear: string) {
  return this.trackRoomDefaults()[this.trackRoomDefaultKey(trackId, studyYear)] || null;
}

trackRoomDefaultRows() {
  return this.roomDefaultTracks().flatMap(track => track.years
    .filter(year => year.student_count > 2)
    .map(year => ({
      track_id: track.id, track_name: track.name, study_year: year.year,
      student_count: year.student_count
    })));
}

filteredTrackRoomDefaultRows() {
  const query = this.trackRoomSearch().trim().toLocaleLowerCase('he');
  return this.trackRoomDefaultRows().filter(row =>
    `${row.track_name} שנה ${row.study_year}`.toLocaleLowerCase('he').includes(query)
  );
}

isSelectedTrackRoom(row: { track_id: number; study_year: string }) {
  return row.track_id === this.selectedRoomDefaultTrackId() && row.study_year === this.selectedRoomDefaultStudyYear();
}

selectTrackRoom(row: { track_id: number; study_year: string }) {
  this.selectedRoomDefaultTrackId.set(row.track_id);
  this.selectedRoomDefaultStudyYear.set(row.study_year);
}

selectedTrackRoom() {
  const trackId = this.selectedRoomDefaultTrackId();
  return trackId === null ? null : {
    track_id: trackId, study_year: this.selectedRoomDefaultStudyYear()
  };
}

saveSelectedClassRoomDefault(roomNumber: string | null) {
  const row = this.selectedClassRoom();
  if (row) this.saveClassRoomDefault(row.class_year, row.class_parallel, roomNumber);
}

saveSelectedTrackRoomDefault(roomNumber: string | null) {
  const row = this.selectedTrackRoom();
  if (row) this.saveTrackRoomDefault(row.track_id, row.study_year, roomNumber);
}

saveClassRoomDefault(classYear: string, classParallel: string, roomNumber: string | null) {
  const key = this.classRoomDefaultKey(classYear, classParallel);
  this.classRoomDefaults.update(defaults => ({ ...defaults, [key]: roomNumber || '' }));
  this.saveRoomDefault(key, {
    kind: 'class', class_year: classYear, class_parallel: classParallel, room_number: roomNumber
  });
}

saveTrackRoomDefault(trackId: number, studyYear: string, roomNumber: string | null) {
  const key = this.trackRoomDefaultKey(trackId, studyYear);
  this.trackRoomDefaults.update(defaults => ({ ...defaults, [key]: roomNumber || '' }));
  this.saveRoomDefault(key, {
    kind: 'track', track_id: trackId, study_year: studyYear, room_number: roomNumber
  });
}

private saveRoomDefault(key: string, data: {
  kind: 'class' | 'track'; class_year?: string; class_parallel?: string;
  track_id?: number; study_year?: string; room_number: string | null;
}) {
  this.savingRoomDefault.set(key);
  this.roomDefaultsMessage.set('');
  this.roomDefaultsError.set('');
  this.api.updateScheduleRoomDefault(data).subscribe({
    next: () => {
      this.savingRoomDefault.set('');
      this.roomDefaultsMessage.set('ברירת המחדל נשמרה');
    },
    error: error => {
      this.savingRoomDefault.set('');
      this.roomDefaultsError.set(error.error?.error || 'שמירת ברירת המחדל נכשלה');
      this.loadRoomDefaults();
    }
  });
}

applyRoomDefaultsToExisting() {
  if (this.applyingRoomDefaults()) return;
  this.applyingRoomDefaults.set(true);
  this.roomDefaultsError.set('');
  this.roomDefaultsMessage.set('');
  this.api.applyScheduleRoomDefaults().subscribe({
    next: result => {
      this.applyingRoomDefaults.set(false);
      this.roomDefaultsMessage.set(
        `עודכנו ${result.kodeshAssigned + result.trackAssigned} שיעורים. ` +
        (result.skippedConflicts ? `${result.skippedConflicts} שיעורים דולגו בגלל תפוסת חדר.` : '')
      );
    },
    error: error => {
      this.applyingRoomDefaults.set(false);
      this.roomDefaultsError.set(error.error?.error || 'החלת ברירות המחדל נכשלה');
    }
  });
}

saveSchoolYearEnd() {
  if (!this.schoolYearEndDate || this.savingSchoolYearEnd()) return;
  this.savingSchoolYearEnd.set(true);
  this.schoolYearEndMessage.set('');
  this.schoolYearEndError.set('');
  this.api.updateScheduleYearEnd(this.schoolYearEndDate).subscribe({
    next: result => {
      this.schoolYearEndDate = result.through_date;
      this.savingSchoolYearEnd.set(false);
      this.schoolYearEndMessage.set('תאריך הסיום נשמר');
    },
    error: error => {
      this.savingSchoolYearEnd.set(false);
      this.schoolYearEndError.set(error.error?.error || 'שמירת תאריך הסיום נכשלה');
    }
  });
this.loadTrackNames();
}

systemRoles(): SystemRole[] {
  return this.permissionConfig()?.roles.map(({ role_key, name, is_system }) => ({ role_key, name, is_system })) || [
    { role_key: 'admin', name: 'מנהלת מערכת', is_system: 1 },
    { role_key: 'secretary', name: 'מזכירות', is_system: 1 },
    { role_key: 'laborant', name: 'לבורנטית', is_system: 1 }
  ];
}

selectedRolePermissions(): RolePermissionSet | null {
  return this.permissionConfig()?.roles.find(role => role.role_key === this.selectedPermissionRole()) || null;
}

featureActionLabel(feature: PermissionFeature, action: PermissionAction): string {
  return action === 'view' && feature.viewLabel ? feature.viewLabel : this.permissionActionLabel(action);
}

permissionActionLabel(action: PermissionAction): string {
  return ({
    view: 'צפייה',
    create: 'הוספה',
    edit: 'עריכה',
    delete: 'מחיקה'
  })[action];
}

permissionGroups(config: PermissionsConfiguration): { label: string; features: PermissionFeature[] }[] {
  const groups: { label: string; features: PermissionFeature[] }[] = [];
  for (const feature of config.catalog) {
    const label = feature.group || 'תחומים נוספים';
    let group = groups.find(item => item.label === label);
    if (!group) {
      group = { label, features: [] };
      groups.push(group);
    }
    group.features.push(feature);
  }
  return groups;
}

permissionSummary(role: RolePermissionSet, config: PermissionsConfiguration): { areas: number; granted: number; total: number } {
  let areas = 0;
  let granted = 0;
  let total = 0;
  for (const feature of config.catalog) {
    const actions = config.actions.filter(action => action === 'view' || feature.supportsChange !== false);
    if (actions.some(action => role.permissions[feature.key]?.[action])) areas++;
    total += actions.length;
    granted += actions.filter(action => role.permissions[feature.key]?.[action]).length;
  }
  return { areas, granted, total };
}

setPermissionPreset(preset: 'view' | 'full' | 'none') {
  const config = this.permissionConfig();
  const role = this.selectedRolePermissions();
  if (!config || !role || role.role_key === 'admin' || this.savingRole()) return;

  const permissions = { ...role.permissions };
  for (const feature of config.catalog) {
    // "צפייה בלבד" לא נותנת הרשאת אישור (הרשאות עם כותרת מיוחדת כמו "רשאית לאשר")
    const enabled = preset === 'full' || (preset === 'view' && !feature.viewLabel);
    permissions[feature.key] = {
      view: enabled,
      create: preset === 'full' && feature.supportsChange !== false,
      edit: preset === 'full' && feature.supportsChange !== false,
      delete: preset === 'full' && feature.supportsChange !== false
    };
  }
  this.permissionConfig.set({
    ...config,
    roles: config.roles.map(item => item.role_key === role.role_key ? { ...role, permissions } : item)
  });
  this.permissionsDirty.set(true);
  this.permissionsMessage.set('');
}

loadPermissionConfig() {
  this.permissionsError.set('');
  this.auth.loadPermissions().subscribe({
    next: config => {
      this.permissionConfig.set(config);
      if (!config.roles.some(role => role.role_key === this.selectedPermissionRole())) {
        this.selectedPermissionRole.set(
          config.roles.find(role => role.role_key !== 'admin')?.role_key || config.roles[0]?.role_key || ''
        );
      }
      this.permissionsDirty.set(false);
    },
    error: error => this.permissionsError.set(error.error?.error || 'טעינת הגדרות ההרשאות נכשלה')
  });
}

selectPermissionRole(roleKey: string) {
  if (this.permissionsDirty()) {
    this.permissionsError.set('שמרי או בטלי את השינויים לפני מעבר לתפקיד אחר');
    return;
  }
  this.permissionsDirty.set(false);
  this.selectedPermissionRole.set(roleKey);
  this.loadPermissionConfig();
}

setRolePermission(feature: string, action: PermissionAction, enabled: boolean) {
  const config = this.permissionConfig();
  const role = this.selectedRolePermissions();
  if (!config || !role || role.role_key === 'admin') return;
  const updatedRole: RolePermissionSet = {
    ...role,
    permissions: {
      ...role.permissions,
      [feature]: { ...role.permissions[feature], [action]: enabled }
    }
  };
  this.permissionConfig.set({
    ...config,
    roles: config.roles.map(item => item.role_key === updatedRole.role_key ? updatedRole : item)
  });
  this.permissionsDirty.set(true);
  this.permissionsMessage.set('');
}

createRole() {
  const name = this.newRoleName().trim();
  if (!name || this.savingRole()) return;
  this.savingRole.set(true);
  this.permissionsError.set('');
  this.permissionsMessage.set('');
  this.http.post<SystemRole>('/api/roles', { name }).subscribe({
    next: role => {
      this.savingRole.set(false);
      this.newRoleName.set('');
      this.selectedPermissionRole.set(role.role_key);
      this.loadPermissionConfig();
      this.loadUsers();
      this.permissionsMessage.set(`התפקיד "${role.name}" נוסף ללא הרשאות. בחרי את ההרשאות המתאימות ושמרי.`);
    },
    error: error => {
      this.savingRole.set(false);
      this.permissionsError.set(error.error?.error || 'יצירת התפקיד נכשלה');
    }
  });
}

saveRolePermissions() {
  const role = this.selectedRolePermissions();
  if (!role || role.role_key === 'admin' || this.savingRole() || !this.permissionsDirty()) return;
  this.savingRole.set(true);
  this.permissionsError.set('');
  this.permissionsMessage.set('');
  this.http.put<{ success: boolean }>(`/api/roles/${encodeURIComponent(role.role_key)}/permissions`, {
    permissions: role.permissions
  }).subscribe({
    next: () => {
      this.savingRole.set(false);
      this.permissionsDirty.set(false);
      this.permissionsMessage.set(`ההרשאות לתפקיד "${role.name}" נשמרו.`);
      this.loadPermissionConfig();
    },
    error: error => {
      this.savingRole.set(false);
      this.permissionsError.set(error.error?.error || 'שמירת ההרשאות נכשלה');
    }
  });
}

sections(): { id: AdminSection; icon: string; label: string }[] {
const all: { id: AdminSection; icon: string; label: string; permission: string; adminOnly?: boolean }[] = [
{ id: 'tracks', icon: '', label: 'מסלולים', permission: 'tracks' },
{ id: 'students', icon: '', label: 'תלמידות', permission: 'students' },
{ id: 'approvals', icon: '', label: 'סוגי אישורים', permission: 'approvals' },
{ id: 'teachers', icon: '', label: 'מורות', permission: 'teachers' },
{ id: 'schedule_admin', icon: '', label: 'מערכת שעות', permission: 'schedule' },
{ id: 'users', icon: '', label: 'משתמשות', permission: 'roles', adminOnly: true },
{ id: 'permissions', icon: '', label: 'הרשאות', permission: 'roles', adminOnly: true },
];
return all.filter(s => s.adminOnly
  ? this.auth.user()?.role === 'admin'
  : this.auth.hasPermission(s.permission));
}

activeSection(): AdminSection | null {
const available = this.sections();
const chosen = this.section();
return available.find(s => s.id === chosen)?.id ?? available[0]?.id ?? null;
}

loadUsers() {
this.http.get<UserAccount[]>('/api/users').subscribe(users => this.users.set(users));
}

trackNames = signal<string[]>([]);
loadingTracks = signal(false);

loadTrackNames() {
  this.loadingTracks.set(true);

  const normalize = (track: string): string =>
    track.trim()
      .split('/')[0]
      .replace(/\s*[-–—]\s*ללא מיסים\s*/gi, '')
      .replace(/\s*ללא מיסים\s*/gi, '')
      .replace(/\s*[-–—]\s*$/g, '')
      .trim();

  const rawNames: string[] = [];
  let pending = 2; // שני קריאות API

  const finalize = () => {
    pending--;
    if (pending > 0) return;
    const unique = [...new Set(rawNames.map(normalize).filter(Boolean))].sort();
    this.trackNames.set(unique);
    this.loadingTracks.set(false);
  };

  this.api.getTracks().subscribe({
    next: r => { rawNames.push(...r.tracks.map((t: any) => t.name)); finalize(); },
    error: () => finalize()
  });

  this.api.getStudents().subscribe({
    next: students => {
      rawNames.push(...students.map((s: any) => (s.track || '').trim().split('/')[0].trim()));
      finalize();
    },
    error: () => finalize()
  });
}

createUser() {
this.userError.set('');
this.http.post('/api/users', this.newUser).subscribe({
next: () => {
this.newUser = { name: '', email: '', password: '', role: 'laborant' };
this.loadUsers();
},
error: error => this.userError.set(error.error?.error || 'לא ניתן ליצור את החשבון')
});
}

passwordTarget = signal<UserAccount | null>(null);
newPassword = signal('');
showNewPassword = signal(false);
showNewUserPassword = signal(false);

// עריכת פרטי משתמשת
editingUser = signal<UserAccount | null>(null);
editUserDraft = { name: '', email: '', coordinator_track: '' };
savingEditUser = signal(false);

startEditUser(user: UserAccount) {
  this.editUserDraft = { name: user.name, email: user.email, coordinator_track: user.coordinator_track || '' };
  this.userError.set('');
  this.editingUser.set(user);
  // אם המשתמשת היא custom role — וודא שהמסלולים נטענו
  if (this.isCoordinatorRole(user.role) && !this.trackNames().length) {
    this.loadTrackNames();
  }
}

isCoordinatorRole(role: string): boolean {
  // role מנוהל = כל role שאינו מהמערכת (is_system=0), כלומר custom
  const sysRoles = ['admin', 'secretary', 'laborant'];
  return !sysRoles.includes(role);
}

saveEditUser() {
  const user = this.editingUser();
  if (!user) return;
  const name  = this.editUserDraft.name.trim();
  const email = this.editUserDraft.email.trim();
  if (!name || !email) { this.userError.set('שם ואימייל הם שדות חובה'); return; }
  this.savingEditUser.set(true);
  this.userError.set('');
  // שמירת שם ואימייל
  this.http.patch(`/api/users/${user.id}`, { name, email }).subscribe({
    next: () => {
      // אם role מנוהל (custom) — שמירת המסלול גם כן
      if (this.isCoordinatorRole(user.role)) {
        const track = this.editUserDraft.coordinator_track || null;
        this.http.put(`/api/users/${user.id}`, { role: user.role, active: !!user.active, coordinator_track: track }).subscribe({
          next: () => { this.savingEditUser.set(false); this.editingUser.set(null); this.loadUsers(); },
          error: (e: any) => { this.savingEditUser.set(false); this.userError.set(e.error?.error || 'שגיאה בעדכון המסלול'); }
        });
      } else {
        this.savingEditUser.set(false);
        this.editingUser.set(null);
        this.loadUsers();
      }
    },
    error: (e: any) => {
      this.savingEditUser.set(false);
      this.userError.set(e.error?.error || 'שגיאה בעדכון הפרטים');
    }
  });
}

// מחיקת משתמשת
deleteUser(user: UserAccount) {
  this.requestTypedConfirmation(`מחיקת ${user.name}`, `מחיקת המשתמשת ${user.name} לצמיתות`, () => {
    this.deleteUserConfirmed(user);
  });
}

private deleteUserConfirmed(user: UserAccount) {
  this.userError.set('');
  this.http.delete(`/api/users/${user.id}`).subscribe({
    next: () => this.loadUsers(),
    error: (e: any) => this.userError.set(e.error?.error || 'לא ניתן למחוק את החשבון')
  });
}

startSetPassword(user: UserAccount) {
this.userError.set('');
this.passwordMessage.set('');
this.resetResult.set(null);
this.newPassword.set('');
this.showNewPassword.set(false);
this.passwordTarget.set(user);
}

savePassword() {
const user = this.passwordTarget();
const password = this.newPassword();
if (!user || this.savingPassword()) return;
if (password.length < 12 || password.length > 128) {
this.userError.set('הסיסמה חייבת להכיל 12 עד 128 תווים');
return;
}
this.userError.set('');
this.passwordMessage.set('');
this.savingPassword.set(true);
this.http.post<{ success: boolean }>(`/api/users/${user.id}/password`, { password }).subscribe({
next: () => {
this.savingPassword.set(false);
this.passwordTarget.set(null);
this.newPassword.set('');
this.passwordMessage.set(`הסיסמה של ${user.name} עודכנה בהצלחה. המשתמשת תצטרך להתחבר מחדש.`);
},
error: error => {
this.savingPassword.set(false);
this.userError.set(error.error?.error || 'לא ניתן לשנות את הסיסמה');
}
});
}

resetPassword(user: UserAccount) {
if (!confirm(`לאפס את הסיסמה של ${user.name}? הסיסמה הנוכחית תפסיק לעבוד והיא תנותק מהמערכת.`)) return;
this.userError.set('');
this.resetResult.set(null);
this.http.post<{ password: string }>(`/api/users/${user.id}/reset-password`, {}).subscribe({
next: result => this.resetResult.set({ name: user.name, password: result.password }),
error: error => this.userError.set(error.error?.error || 'לא ניתן לאפס את הסיסמה')
});
}

resetDatabase() {
this.resetDbMessage.set('');
this.resetDbError.set(false);
this.requestTypedConfirmation('מחיקת כל התלמידות', 'מחיקת נתוני התלמידות, המסלולים, הדרישות והמבחנים', () => {
  this.resetDatabaseConfirmed();
});
}

private resetDatabaseConfirmed() {
this.resettingDb.set(true);
this.api.resetDatabase().subscribe({
next: (result) => {
this.resettingDb.set(false);
this.loadTotal();
this.resetDbError.set(false);
this.resetDbMessage.set(`${result.message} (נמחקו תלמידות: ${result.cleared['students']}, מסלולים: ${result.cleared['tracks']}, מבחנים: ${result.cleared['exams']})`);
},
error: (error) => {
this.resettingDb.set(false);
this.resetDbError.set(true);
this.resetDbMessage.set(error.error?.error || 'איפוס מסד הנתונים נכשל');
}
});
}

private requestTypedConfirmation(expected: string, description: string, action: () => void, confirmLabel = 'אישור ומחיקה') {
  this.typedConfirmationInput.set('');
  this.typedConfirmation.set({ expected, description, action, confirmLabel });
}

cancelTypedConfirmation() {
  this.typedConfirmation.set(null);
  this.typedConfirmationInput.set('');
}

confirmTypedAction() {
  const confirmation = this.typedConfirmation();
  if (!confirmation || this.typedConfirmationInput() !== confirmation.expected) return;
  this.cancelTypedConfirmation();
  confirmation.action();
}

updateUser(user: UserAccount, role: UserRole, active: boolean) {
this.userError.set('');
const coordinatorTrack = role === 'coordinator' ? (user.coordinator_track || null) : null;
this.http.put(`/api/users/${user.id}`, { role, active, coordinator_track: coordinatorTrack }).subscribe({
next: () => this.loadUsers(),
error: error => {
this.userError.set(error.error?.error || 'לא ניתן לעדכן את החשבון');
this.loadUsers();
}
});
}


loadTotal() {
this.http.get<any[]>('/api/students').subscribe(s => this.totalImported.set(s.length));
}

// ── Teachers ──────────────────────────────────────────────
teachers = signal<any[]>([]);
teacherQuery = signal('');
filteredTeachers = computed(() => {
  const query = this.teacherQuery().trim().toLocaleLowerCase();
  if (!query) return this.teachers();
  return this.teachers().filter(teacher =>
    [teacher.name, teacher.specialization, teacher.subject, teacher.email, teacher.phone]
      .some(value => String(value || '').toLocaleLowerCase().includes(query))
  );
});
newTeacherName = '';
newTeacherSubject = '';
newTeacherSpecialization = '';
newTeacherSpecializationText = '';
newTeacherEmail = '';
newTeacherPhone = '';
newTeacherUsername = '';
newTeacherPassword = '';
newTeacherIdNumber = '';
savingTeacher = signal(false);
teacherMsg = signal<string | null>(null);
editingTeacherId = signal(0);
editTeacherDraft = { name: '', subject: '', specialization: '', email: '', phone: '', id_number: '', teacher_code: '' };
editTeacherSpecializationText = '';
draggingTeachers = signal(false);
importingTeachers = signal(false);
teacherImportResult = signal<{ imported: number; skipped: number } | null>(null);
importingCreds = signal(false);
credImportResult = signal<{ imported: number; skipped: number } | null>(null);
credImportError = signal('');
draggingSchedule = signal(false);
importingSchedule = signal(false);
scheduleImportResult = signal<any>(null);
scheduleImportWeek = '';

familyLeaveEvents: { key: FamilyLeaveEvent; label: string }[] = [
  { key: 'wedding', label: 'חופשה לחתונה' },
  { key: 'engagement', label: 'חופשה לאירוסין' },
];
familyLeave: FamilyLeaveSettings = {
  wedding: { enabled: false, days_before: 7, days_after: 7, until_wedding: false, max_days: null },
  engagement: { enabled: false, days_before: 0, days_after: 6, until_wedding: false, max_days: 2 },
  custom: [],
};
newFamilyEventLabel = '';
savingFamilyLeave = signal(false);
familyLeaveMessage = signal('');
familyLeaveError = signal('');

schoolYearEndDate = '2027-08-31';
savingSchoolYearEnd = signal(false);
schoolYearEndMessage = signal('');
schoolYearEndError = signal('');
roomDefaultRooms = signal<{ number: string; name: string }[]>([]);
roomDefaultClasses = signal<{ class_year: string; class_parallel: string }[]>([]);
roomDefaultTracks = signal<{ id: number; name: string; years: { year: string; student_count: number }[] }[]>([]);
classRoomSearch = signal('');
trackRoomSearch = signal('');
classRoomDefaults = signal<Record<string, string>>({});
trackRoomDefaults = signal<Record<string, string>>({});
selectedClassRoomKey = signal('');
selectedRoomDefaultTrackId = signal<number | null>(null);
selectedRoomDefaultStudyYear = signal('ה');
roomDefaultsLoading = signal(true);
applyingRoomDefaults = signal(false);
savingRoomDefault = signal('');
roomDefaultsMessage = signal('');
roomDefaultsError = signal('');

periods = signal<any[]>([]);
editingPeriodId = signal(0);
periodError = signal('');
periodDraft = { name: '', start_time: '', end_time: '', is_break: false };

loadPeriods() {
  this.api.getLessonPeriods().subscribe({ next: p => this.periods.set(p), error: () => {} });
}
resetPeriodDraft() {
  this.editingPeriodId.set(0);
  this.periodDraft = { name: '', start_time: '', end_time: '', is_break: false };
}
editPeriod(p: any) {
  this.editingPeriodId.set(p.id);
  this.periodDraft = { name: p.name, start_time: p.start_time, end_time: p.end_time, is_break: !!p.is_break };
}
savePeriod() {
  this.periodError.set('');
  const id = this.editingPeriodId();
  const req = id ? this.api.updateLessonPeriod(id, this.periodDraft) : this.api.createLessonPeriod(this.periodDraft);
  req.subscribe({
    next: () => { this.resetPeriodDraft(); this.loadPeriods(); },
    error: (e: any) => this.periodError.set(e.error?.error || 'שגיאה בשמירה')
  });
}
deletePeriod(id: number) {
  if (!confirm('למחוק שורה זו מהרשימה? שיעורים קיימים בלוח לא יושפעו.')) return;
  this.api.deleteLessonPeriod(id).subscribe({ next: () => this.loadPeriods() });
}

private readonly teacherColors = ['#dbeafe','#dcfce7','#fef3c7','#fce7f3','#ede9fe','#ffedd5','#e0f2fe','#f0fdf4'];
teacherColor(id: number) { return this.teacherColors[(id - 1) % this.teacherColors.length]; }

loadTeachers() {
  this.api.getTeachers().subscribe({ next: t => this.teachers.set(t), error: () => {} });
  this.api.getTeacherSpecializationOptions().subscribe({
    next: r => this.specializationOptions.set(r.options),
    error: () => {}
  });
}

specializationOptions = signal<string[]>([]);
specializationMapper = signal<{ items: UnknownSpecializationItem[]; options: string[]; source: 'import' | 'check' } | null>(null);
pendingTeacherImportFile: File | null = null;
applyingSpecializations = signal(false);
specializationCheckMsg = signal<string | null>(null);

checkTeacherSpecializations() {
  this.specializationCheckMsg.set(null);
  this.api.checkTeacherSpecializations().subscribe({
    next: r => {
      if (!r.unknown.length) {
        this.specializationCheckMsg.set('✓ כל ההתמחויות של המורות תואמות למסלולים קיימים');
        return;
      }
      this.specializationMapper.set({ items: r.unknown, options: r.options, source: 'check' });
    },
    error: e => this.specializationCheckMsg.set('שגיאה: ' + (e.error?.error || 'הבדיקה נכשלה'))
  });
}

closeSpecializationMapper() {
  if (this.applyingSpecializations()) return;
  this.specializationMapper.set(null);
  this.pendingTeacherImportFile = null;
  this.importingTeachers.set(false);
}

confirmSpecializationMapper(mappings: Record<string, string>) {
  const state = this.specializationMapper();
  if (!state) return;
  this.applyingSpecializations.set(true);
  if (state.source === 'check') {
    this.api.fixTeacherSpecializations(mappings).subscribe({
      next: r => {
        this.applyingSpecializations.set(false);
        this.specializationMapper.set(null);
        this.specializationCheckMsg.set(`✓ עודכנו ${r.updated} מורות`);
        this.loadTeachers();
      },
      error: e => {
        this.applyingSpecializations.set(false);
        this.specializationCheckMsg.set('שגיאה: ' + (e.error?.error || 'העדכון נכשל'));
      }
    });
    return;
  }
  const file = this.pendingTeacherImportFile;
  if (!file) { this.applyingSpecializations.set(false); return; }
  this.api.importTeachersExcel(file, mappings).subscribe({
    next: r => {
      this.applyingSpecializations.set(false);
      this.specializationMapper.set(null);
      this.finishTeacherImport(r);
    },
    error: (e: any) => {
      this.applyingSpecializations.set(false);
      this.specializationMapper.set(null);
      this.importingTeachers.set(false);
      alert(e.error?.error || 'שגיאה בייבוא');
    }
  });
}

private finishTeacherImport(r: TeacherImportResponse) {
  this.importingTeachers.set(false);
  this.pendingTeacherImportFile = null;
  if (r.needs_mapping) return;
  this.teacherImportResult.set(r);
  this.loadTeachers();
}

private normalizeSpecializations(value: unknown): string[] {
  return [...new Set(String(value || '').split(/[;,،]/).map(item => item.trim()).filter(Boolean))];
}

createTeacher() {
  if (!this.newTeacherName.trim()) { this.teacherMsg.set('שגיאה: שם המורה הוא שדה חובה'); return; }
  this.savingTeacher.set(true); this.teacherMsg.set(null);
  this.api.createTeacher({
    name: this.newTeacherName.trim(),
    subject: this.newTeacherSubject.trim() || undefined,
    specialization: this.normalizeSpecializations(this.newTeacherSpecialization).join(', ') || undefined,
    email: this.newTeacherEmail.trim() || undefined,
    phone: this.newTeacherPhone.trim() || undefined,
  }).subscribe({
    next: created => {
      const name = this.newTeacherName;
      const creds = {
        username: this.newTeacherUsername.trim(),
        password: this.newTeacherPassword.trim(),
        id_number: this.newTeacherIdNumber.trim()
      };
      const finish = (msg: string) => {
        this.savingTeacher.set(false);
        this.teacherMsg.set(msg);
        this.newTeacherName = ''; this.newTeacherSubject = ''; this.newTeacherSpecialization = '';
        this.newTeacherEmail = ''; this.newTeacherPhone = '';
        this.newTeacherUsername = ''; this.newTeacherPassword = ''; this.newTeacherIdNumber = '';
        this.loadTeachers();
      };
      if (!creds.username && !creds.password && !creds.id_number) {
        finish(`✓ המורה "${name}" נוספה`);
        return;
      }
      this.api.updateTeacherCredentials(created.id, creds).subscribe({
        next: () => finish(`✓ המורה "${name}" נוספה`),
        error: () => finish(`שגיאה: המורה "${name}" נוספה, אך שמירת פרטי המחשב נכשלה`)
      });
    },
    error: e => { this.savingTeacher.set(false); this.teacherMsg.set('שגיאה: ' + (e.error?.error || 'לא ניתן להוסיף')); }
  });
}

startEditTeacher(t: any) {
  this.editingTeacherId.set(t.id);
  this.editTeacherDraft = { name: t.name, subject: t.subject || '', specialization: t.specialization || '', email: t.email || '', phone: t.phone || '', id_number: t.id_number || '', teacher_code: t.teacher_code || '' };
}

saveTeacher(id: number) {
  const data = {
    ...this.editTeacherDraft,
    specialization: this.normalizeSpecializations(this.editTeacherDraft.specialization).join(', ')
  };
  this.api.updateTeacher(id, data).subscribe({
    next: () => { this.editingTeacherId.set(0); this.loadTeachers(); },
    error: e => alert(e.error?.error || 'שגיאה')
  });
}

deleteTeacher(id: number) {
  if (!confirm('למחוק מורה זו? כל השיעורים שלה ימחקו גם כן.')) return;
  this.api.deleteTeacher(id).subscribe({ next: () => this.loadTeachers() });
}

deleteAllTeachers() {
  this.deleteAllTeachersMessage.set('');
  this.deleteAllTeachersError.set(false);
  this.requestTypedConfirmation('מחיקת כל המורות', 'מחיקת כל המורות, השיעורים והנוכחות שלהן', () => {
    this.deleteAllTeachersConfirmed();
  });
}

private deleteAllTeachersConfirmed() {
  this.deletingAllTeachers.set(true);
  this.api.deleteAllTeachers().subscribe({
    next: result => {
      this.deletingAllTeachers.set(false);
      this.deleteAllTeachersMessage.set(`המחיקה הושלמה. נמחקו ${result.deleted} מורות.`);
      this.loadTeachers();
    },
    error: e => {
      this.deletingAllTeachers.set(false);
      this.deleteAllTeachersError.set(true);
      this.deleteAllTeachersMessage.set(e.error?.error || 'שגיאה במחיקת המורות');
    }
  });
}

onTeacherFileChange(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  (e.target as HTMLInputElement).value = '';
  if (file) this.importTeachers(file);
}

importColorPrints(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  this.colorPrintImporting.set(true);
  this.colorPrintResult.set(null);
  this.colorPrintError.set('');
  this.api.importColorPrints(file).subscribe({
    next: res => {
      this.colorPrintImporting.set(false);
      this.colorPrintResult.set(res);
      (e.target as HTMLInputElement).value = '';
    },
    error: err => {
      this.colorPrintImporting.set(false);
      this.colorPrintError.set(err.error?.error || 'ייבוא נכשל');
      (e.target as HTMLInputElement).value = '';
    }
  });
}

importTeacherCredentials(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  this.importingCreds.set(true);
  this.credImportResult.set(null);
  this.credImportError.set('');
  this.api.importTeacherCredentials(file).subscribe({
    next: res => {
      this.importingCreds.set(false);
      this.credImportResult.set(res);
      (e.target as HTMLInputElement).value = '';
    },
    error: err => {
      this.importingCreds.set(false);
      this.credImportError.set(err.error?.error || 'ייבוא נכשל');
      (e.target as HTMLInputElement).value = '';
    }
  });
}

onDropTeachers(e: DragEvent) {
  e.preventDefault(); this.draggingTeachers.set(false);
  const file = e.dataTransfer?.files?.[0];
  if (file) this.importTeachers(file);
}
importTeachers(file: File) {
  this.importingTeachers.set(true); this.teacherImportResult.set(null);
  this.api.importTeachersExcel(file).subscribe({
    next: r => {
      if (r.needs_mapping) {
        this.pendingTeacherImportFile = file;
        this.specializationMapper.set({ items: r.unknown, options: r.options, source: 'import' });
        return;
      }
      this.finishTeacherImport(r);
    },
    error: (e: any) => { this.importingTeachers.set(false); alert(e.error?.error || 'שגיאה בייבוא'); }
  });
}

onScheduleFileChange(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (file) this.importSchedule(file);
}
onDropSchedule(e: DragEvent) {
  e.preventDefault(); this.draggingSchedule.set(false);
  if (!this.scheduleImportWeek) return;
  const file = e.dataTransfer?.files?.[0];
  if (file) this.importSchedule(file);
}
importSchedule(file: File) {
  if (!this.scheduleImportWeek) return;
  this.importingSchedule.set(true); this.scheduleImportResult.set(null);
  this.api.importScheduleExcel(file, this.scheduleImportWeek).subscribe({
    next: (r: any) => { this.importingSchedule.set(false); this.scheduleImportResult.set(r); },
    error: (e: any) => { this.importingSchedule.set(false); this.scheduleImportResult.set({ error: e.error?.error || 'שגיאה' }); }
  });
}

loadApprovals() {
this.api.getApprovalTypes().subscribe(t => this.approvalTypes.set(t));
this.api.getApprovalSigners().subscribe(s => this.approvalSigners.set(s));
}

newApproval() {
this.approvalSaveError.set('');
this.resetPendingBackground();
const first = this.approvalSigners()[0];
this.editingApproval.set({ id: null, name: '', template: '', type: 'regular', signer_ids: first ? [first.id] : [], background_url: null });
}

editApproval(t: any) {
this.approvalSaveError.set('');
this.resetPendingBackground();
this.editingApproval.set({ ...t, signer_ids: [...(t.signer_ids || [])] });
}

isSignerSelected(id: number): boolean {
return this.editingApproval()?.signer_ids.includes(id) ?? false;
}

toggleSigner(id: number) {
const t = this.editingApproval();
if (!t) return;
const ids: number[] = t.signer_ids;
this.editingApproval.set({ ...t, signer_ids: ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id] });
}

backgroundPreview(): string | null {
const pending = this.pendingBackground();
if (pending === null) return null;
if (pending) return this.pendingBackgroundUrl();
return this.editingApproval()?.background_url || null;
}

onBackgroundFile(event: Event) {
const input = event.target as HTMLInputElement;
const file = input.files?.[0];
input.value = '';
if (!file) return;
if (file.size > 5 * 1024 * 1024) {
this.approvalSaveError.set('קובץ הרקע גדול מדי (עד 5MB).');
return;
}
this.approvalSaveError.set('');
this.resetPendingBackground();
this.pendingBackground.set(file);
this.pendingBackgroundUrl.set(URL.createObjectURL(file));
}

clearBackground() {
this.resetPendingBackground();
this.pendingBackground.set(null);
}

private resetPendingBackground() {
const url = this.pendingBackgroundUrl();
if (url) URL.revokeObjectURL(url);
this.pendingBackgroundUrl.set(null);
this.pendingBackground.set(undefined);
}

saveApproval() {
const t = this.editingApproval()!;
this.approvalSaveError.set('');
this.savingApproval.set(true);
const data = { name: t.name, template: t.template, type: t.type, signer_ids: t.signer_ids };
const obs = t.id ? this.api.updateApprovalType(t.id, data) : this.api.createApprovalType(data);
const fail = (error: any, fallback: string) => {
this.savingApproval.set(false);
this.loadApprovals();
this.approvalSaveError.set(error.error?.error || fallback);
};
obs.subscribe({
next: (result: any) => {
const id = t.id || result?.id;
// אחרי שסוג האישור נשמר — שומרים גם את שינוי הרקע, אם היה
const pending = this.pendingBackground();
const background = pending === undefined || !id ? null
: pending ? this.api.uploadApprovalBackground(id, pending)
: t.background_url ? this.api.removeApprovalBackground(id) : null;
const done = () => {
this.savingApproval.set(false);
this.resetPendingBackground();
this.loadApprovals();
this.editingApproval.set(null);
};
if (!background) return done();
background.subscribe({
next: done,
error: error => {
if (!t.id) this.editingApproval.set({ ...t, id });
fail(error, 'האישור נשמר, אבל שמירת הרקע נכשלה. נסי שוב.');
}
});
},
error: (error) => fail(error, 'שמירת האישור נכשלה. נסי שוב.')
});
}

deleteApproval(id: number) {
if (!confirm('למחוק סוג אישור זה?')) return;
this.api.deleteApprovalType(id).subscribe(() => this.loadApprovals());
}

varsHint(type: string): string {
const base = 'משתנים זמינים: <code>{{\u05e9\u05dd}}</code> <code>{{\u05ea\u05d6}}</code> <code>{{\u05e9\u05e0\u05d4}}</code> <code>{{\u05de\u05e1\u05dc\u05d5\u05dc}}</code>';
const extra = ' <code>{{\u05ea\u05d0\u05e8\u05d9\u05da \u05dc\u05d9\u05d3\u05d4}}</code> <code>{{\u05db\u05ea\u05d5\u05d1\u05ea}}</code>';
return type === 'single' ? base + extra : base;
}

onFileChange(e: Event) {
const files = (e.target as HTMLInputElement).files;
if (files) this.importFiles(Array.from(files));
}

onDrop(e: DragEvent) {
e.preventDefault();
this.dragging.set(false);
const files = Array.from(e.dataTransfer?.files ?? []);
if (files.length) this.importFiles(files);
}

importFiles(files: File[]) {
this.results.set([]);
this.importing.set(true);
let done = 0;
const newResults: {
filename: string;
ok: boolean;
imported?: number;
skipped?: number;
withBirthDate?: number;
withAddress?: number;
withPhoneCode?: number;
withGovPassword?: number;
mergedExisting?: number;
addedExtraFields?: number;
error?: string;
}[] = [];

files.forEach(file => {
const fd = new FormData();
fd.append('file', file);
this.http.post<any>('/api/students/import', fd).subscribe({
next: (r) => {
newResults.push({
filename: file.name,
ok: true,
imported: r.imported,
skipped: r.skipped,
withBirthDate: r.withBirthDate,
withAddress: r.withAddress,
withPhoneCode: r.withPhoneCode,
withGovPassword: r.withGovPassword,
mergedExisting: r.mergedExisting,
addedExtraFields: r.addedExtraFields
});
if (++done === files.length) { this.importing.set(false); this.results.set([...newResults]); this.loadTotal(); }
},
error: (e) => {
newResults.push({ filename: file.name, ok: false, error: e.error?.error || 'שגיאה' });
if (++done === files.length) { this.importing.set(false); this.results.set([...newResults]); }
}
});
});
}
}

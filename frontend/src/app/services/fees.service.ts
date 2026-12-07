import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FeeGroup, FeeStatus, FeeStudentRow, FeeTarget, PaymentMethod } from '../utils/fees';

export interface FeeSummary {
  id: number; title: string; description: string | null; created_at: string; amount: number;
  student_count: number; paid_count: number; expected: number; collected: number; outstanding: number;
}

export interface FeeDetail {
  id: number; title: string; description: string | null; created_at: string; amount: number;
  students: FeeStudentRow[];
}

export interface FeeCandidate { id: number; name: string; id_number: string; track: string | null; year: string | null; }

export interface StudentFee {
  fee_id: number; charge_id: number; title: string; amount: number; paid: number; balance: number; status: FeeStatus;
}

export interface NewFee {
  title: string; amount: number; description?: string;
  targets: FeeTarget[]; include_student_ids: number[]; exclude_student_ids: number[];
}

@Injectable({ providedIn: 'root' })
export class FeesService {
  private base = '/api/fees';

  constructor(private http: HttpClient) {}

  list() { return this.http.get<FeeSummary[]>(this.base); }
  searchStudents(q: string) { return this.http.get<FeeCandidate[]>(`${this.base}/student-search`, { params: { q } }); }
  groups() { return this.http.get<FeeGroup[]>(`${this.base}/groups`); }
  preview(body: Pick<NewFee, 'targets' | 'include_student_ids' | 'exclude_student_ids'>) {
    return this.http.post<FeeCandidate[]>(`${this.base}/preview`, body);
  }
  create(body: NewFee) { return this.http.post<{ id: number; studentCount: number }>(this.base, body); }
  get(id: number) { return this.http.get<FeeDetail>(`${this.base}/${id}`); }
  update(id: number, body: { title?: string; description?: string; amount?: number }) { return this.http.put(`${this.base}/${id}`, body); }
  remove(id: number) { return this.http.delete(`${this.base}/${id}`); }
  addStudents(id: number, studentIds: number[]) { return this.http.post<{ added: number }>(`${this.base}/${id}/students`, { student_ids: studentIds }); }
  removeStudent(id: number, studentId: number) { return this.http.delete(`${this.base}/${id}/students/${studentId}`); }
  recordPayment(chargeId: number, body: { amount: number; method: PaymentMethod; paid_at: string; note?: string }) {
    return this.http.post<{ id: number; balance: number }>(`${this.base}/charges/${chargeId}/payments`, body);
  }
  deletePayment(paymentId: number) { return this.http.delete(`${this.base}/payments/${paymentId}`); }
  byStudent(studentId: number) { return this.http.get<StudentFee[]>(`${this.base}/by-student/${studentId}`); }

  getPaymentConfig() {
    return this.http.get<{ provider: string; enabled: boolean; isTest: boolean }>(`${this.base}/payment-config`);
  }
  startCardPaymentSession(chargeId: number, body: { publicBaseUrl: string }) {
    return this.http.post<{ sessionId: string; url: string; returnOrigin: string; isTest: boolean }>(`${this.base}/charges/${chargeId}/payment-sessions`, body);
  }
  confirmCardPaymentSession(chargeId: number, sessionId: string) {
    return this.http.post<{ paymentMethodId: number; last4: string; expiry: string; holder: string }>(`${this.base}/charges/${chargeId}/confirm-payment`, { sessionId });
  }
  chargeCardPayment(chargeId: number, body: { amount: number; paymentMethodId?: number | null }) {
    return this.http.post<{ ok: boolean; transaction?: any; declined?: boolean; message?: string }>(`${this.base}/charges/${chargeId}/charge`, body);
  }
}

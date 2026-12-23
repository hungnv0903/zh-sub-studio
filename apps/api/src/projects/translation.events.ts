import { Injectable } from '@nestjs/common';
import { filter, map, Observable, Subject } from 'rxjs';
import type { MessageEvent } from '@nestjs/common';
import type { ProjectStatus } from './schemas/project.schema';

export interface TranslationProgressEvent {
  projectId: string;
  jobId?: string;
  status: ProjectStatus;
  completedChunks: number;
  totalChunks: number;
  percent: number;
  missingIds?: number[];
  errorMessage?: string;
}

@Injectable()
export class TranslationEventsService {
  private readonly subject = new Subject<TranslationProgressEvent>();
  private readonly ephemeralByokKeys = new Map<string, string>();

  emit(event: TranslationProgressEvent): void {
    this.subject.next(event);
  }

  streamForProject(projectId: string): Observable<MessageEvent> {
    return this.subject.asObservable().pipe(
      filter((event) => event.projectId === projectId),
      map((event): MessageEvent => ({ data: event })),
    );
  }

  setEphemeralKey(jobId: string, apiKey: string): void {
    const trimmed = apiKey.trim();
    if (trimmed.length > 0) {
      this.ephemeralByokKeys.set(jobId, trimmed);
    }
  }

  consumeEphemeralKey(jobId: string): string | undefined {
    const key = this.ephemeralByokKeys.get(jobId);
    this.ephemeralByokKeys.delete(jobId);
    return key;
  }
}

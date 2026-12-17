export type HealthStatus = 'healthy' | 'unhealthy' | 'degraded';

export interface HealthCheck {
  status: HealthStatus;
  latency_ms: number;
  error?: string;
}

export interface HealthCheckResponse {
  status: HealthStatus;
  timestamp: string;
  version: string;
  uptime_seconds: number;
  checks: {
    database: HealthCheck;
    redis: HealthCheck;
  };
}

export interface LivenessResponse {
  status: 'ok';
  timestamp: string;
}

export interface MetricsConfig {
  enabled: boolean;
  path: string;
  prefix: string;
}

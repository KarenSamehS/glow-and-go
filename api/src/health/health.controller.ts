import { Controller, Get } from '@nestjs/common';

@Controller('health')
export class HealthController {
  /** Says only that the API is running. It does not check the database. */
  @Get()
  check(): { status: 'ok' } {
    return { status: 'ok' };
  }
}

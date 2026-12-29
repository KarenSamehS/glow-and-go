import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiServiceUnavailableResponse,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { minutes, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { AdminOnly } from '../auth/admin-only';
import { AskDto, HelpAnswerDto } from './help.dto';
import { HelpService } from './help.service';

@Controller('admin/help')
@AdminOnly()
@UseGuards(ThrottlerGuard)
export class HelpController {
  constructor(private readonly help: HelpService) {}

  /**
   * Answers a question about how the app works from docs/guide.md, and lists
   * the sections the answer came from.
   */
  @Post('ask')
  @HttpCode(HttpStatus.OK)
  // Each question costs AI requests, and the free tier allows few a day.
  @Throttle({ default: { limit: 20, ttl: minutes(10) } })
  @ApiTooManyRequestsResponse({ description: 'Too many questions. Try later.' })
  @ApiServiceUnavailableResponse({
    description: 'The assistant is off, or the AI service did not answer.',
  })
  ask(@Body() { question }: AskDto): Promise<HelpAnswerDto> {
    return this.help.ask(question);
  }
}

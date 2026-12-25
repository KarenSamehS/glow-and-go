import { Body, Controller, Get, Put } from '@nestjs/common';
import { AdminOnly } from '../auth/admin-only';
import { PublicSettingsDto, SettingsDto } from './settings.dto';
import { SettingsService } from './settings.service';

@Controller('settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  /** What the site tells customers: deposit, delivery fees and next batch. */
  @Get('public')
  getPublic(): Promise<PublicSettingsDto> {
    return this.settings.getPublic();
  }
}

@Controller('admin/settings')
@AdminOnly()
export class AdminSettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  get(): Promise<SettingsDto> {
    return this.settings.getAll();
  }

  /** Saves every setting. Orders whose price is confirmed stay as they are. */
  @Put()
  update(@Body() body: SettingsDto): Promise<SettingsDto> {
    return this.settings.update(body);
  }
}

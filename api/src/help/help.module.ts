import { Module } from '@nestjs/common';
import { GuideFile } from './guide-file';
import { chooseHelpAi, HelpAi } from './help-ai';
import { HelpController } from './help.controller';
import { HelpService } from './help.service';

@Module({
  controllers: [HelpController],
  providers: [
    HelpService,
    { provide: HelpAi, useFactory: () => chooseHelpAi(process.env) },
    { provide: GuideFile, useFactory: () => new GuideFile() },
  ],
})
export class HelpModule {}

import openai from '@lobehub/icons-static-svg/icons/openai.svg?raw';
import claude from '@lobehub/icons-static-svg/icons/claude-color.svg?raw';
import gemini from '@lobehub/icons-static-svg/icons/gemini-color.svg?raw';
import deepseek from '@lobehub/icons-static-svg/icons/deepseek-color.svg?raw';
import grok from '@lobehub/icons-static-svg/icons/grok.svg?raw';
import aws from '@lobehub/icons-static-svg/icons/aws-color.svg?raw';
import azure from '@lobehub/icons-static-svg/icons/azure-color.svg?raw';
import googlecloud from '@lobehub/icons-static-svg/icons/googlecloud-color.svg?raw';
import nvidia from '@lobehub/icons-static-svg/icons/nvidia-color.svg?raw';
import cloudflare from '@lobehub/icons-static-svg/icons/cloudflare-color.svg?raw';
// Simple Icons v13 (CC0), tinted for display on glass.
import libreoffice from './marks/libreoffice.svg?raw';
import gimp from './marks/gimp.svg?raw';
import krita from './marks/krita.svg?raw';
import netflix from './marks/netflix.svg?raw';
import primevideo from './marks/primevideo.svg?raw';

export const categories = ['AI agents', 'Compute', 'Software', 'Streaming'] as const;

export const categoryMarks = {
  'AI agents': [
    openai.replaceAll('currentColor', '#10b981'), claude, gemini, deepseek,
    grok.replaceAll('currentColor', '#7398c8'),
  ],
  Compute: [aws.replaceAll('currentColor', '#ff9900'), azure, googlecloud, nvidia, cloudflare],
  Software: [libreoffice, gimp, krita],
  Streaming: [netflix, primevideo],
} satisfies Record<typeof categories[number], string[]>;

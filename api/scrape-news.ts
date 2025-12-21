import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import fetch from 'node-fetch';
import * as cheerio from 'cheerio';
import OpenAI from 'openai';

const supabaseUrl = process.env.SUPABASE_URL!;
const supabaseKey = process.env.SUPABASE_KEY!;
const supabase = createClient(supabaseUrl, supabaseKey);

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY! });

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ message: 'Method not allowed' });
  }

  try {
    const response = await fetch('https://www.theshillongtimes.com'); // replace with actual site
    const html = await response.text();
    const $ = cheerio.load(html);

    const articles: any[] = [];

    $('.news-item').each((_, el) => { // update selector
      try {
        const title = $(el).find('h2 a').text().trim();
        const link = $(el).find('h2 a').attr('href');
        const image = $(el).find('img').attr('src') || '/fallback.jpg';
        const rawText = $(el).find('p').text().trim();
        const source = 'The Shillong Times';

        const dateAttr = $(el).find('.date-class').text().trim(); // adjust selector
        const published_at = dateAttr ? new Date(dateAttr).toISOString() : new Date().toISOString();

        if (title && link) {
          articles.push({ title, rawText, image, link, source, published_at });
        }
      } catch (err) {
        console.error('Error parsing article:', err);
      }
    });

    let insertedCount = 0;

    for (const article of articles) {
      try {
        const completion = await openai.chat.completions.create({
          model: 'gpt-4o-mini',
          messages: [
            { role: 'system', content: 'You are a helpful assistant that summarizes news in 1 concise paragraph.' },
            { role: 'user', content: `Summarize this news article in 1 paragraph:\n\n${article.rawText || article.title}` }
          ],
          temperature: 0.3
        });

        const summary = completion.choices[0].message?.content?.trim() || article.rawText;

        await supabase.from('news').upsert({
          title: article.title,
          summary,
          image: article.image,
          link: article.link,
          source: article.source,
          published_at: article.published_at
        }, { onConflict: ['link'] });

        insertedCount++;
      } catch (err) {
        console.error('Error processing article AI or Supabase:', err);
      }
    }

    return res.status(200).json({ message: `Processed ${articles.length} articles. Inserted/Updated: ${insertedCount}` });
  } catch (err) {
    console.error('Scraper failed:', err);
    return res.status(500).json({ error: err.message });
  }
}

// /api/scrape-news.ts
import { createClient } from '@supabase/supabase-js'
import fetch from 'node-fetch'
import * as cheerio from 'cheerio'
import OpenAI from 'openai'

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_ANON_KEY!
)

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY!
})

const HOME_URL = 'https://theshillongtimes.com/'

export default async function handler(req, res) {
  try {
    const homepage = await fetch(HOME_URL)
    const html = await homepage.text()
    const $ = cheerio.load(html)

    const links = new Set<string>()

    $('h3 a').each((_, el) => {
      let link = $(el).attr('href')
      if (!link) return
      if (!link.startsWith('http')) {
        link = `https://theshillongtimes.com${link}`
      }
      links.add(link)
    })

    let processed = 0

    for (const link of links) {
      try {
        const page = await fetch(link)
        const pageHtml = await page.text()
        const $$ = cheerio.load(pageHtml)

        const title =
          $$('meta[property="og:title"]').attr('content') ||
          $$('h1').first().text().trim()

        if (!title) continue

        const text = $$('article p')
          .map((_, p) => $$(p).text())
          .get()
          .join(' ')
          .slice(0, 4000)

        if (!text) continue

        const ai = await openai.chat.completions.create({
          model: 'gpt-4o-mini',
          messages: [
            { role: 'user', content: `Summarize in 4 lines:\n${text}` }
          ]
        })

        const summary = ai.choices[0]?.message?.content
        if (!summary) continue

        const image =
          $$('meta[property="og:image"]').attr('content') || ''

        await supabase.from('news_summaries').upsert(
          {
            title,
            summary,
            link,
            image
          },
          { onConflict: ['link'] }
        )

        processed++
      } catch (e) {
        console.error('Article failed:', link)
      }
    }

    res.json({ success: true, processed })
  } catch (err) {
    res.status(500).json({ error: 'Scraper failed' })
  }
}

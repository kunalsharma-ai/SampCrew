import { describe, expect, it } from 'vitest';
import { isSystemEmail, splitEmailFooter, systemEmailContent, systemEmailHtml } from './email-templates';

/** Issue #142: one standard design for every email SampCrew writes itself. */
describe('standard system email', () => {
  const text = 'Hello Priya,\n\nYour leave <request> for 2 days was approved.\n\nOpen in SampCrew: https://app.example.com/leave?x=1&y=2\n\n--\nSampCrew by SAMPLEDGE. You received this because you have an account.';

  it('splits the footer off the message', () => {
    expect(splitEmailFooter(text)).toEqual({ message: text.slice(0, text.indexOf('\n\n--\n')), footer: 'SampCrew by SAMPLEDGE. You received this because you have an account.' });
    expect(splitEmailFooter('No footer')).toEqual({ message: 'No footer', footer: null });
  });

  it('turns the closing link line into a button with its label and a copyable link', () => {
    const html = systemEmailContent('Approved.\n\nOpen in SampCrew: https://app.example.com/leave?x=1&y=2');
    expect(html).toContain('<a href="https://app.example.com/leave?x=1&amp;y=2" style="display:inline-block');
    expect(html).toContain('>Open in SampCrew</a>');
    expect(html).toContain('copy this link');
    // The older wording reads as a proper call to action.
    expect(systemEmailContent('Open SampCrew: https://a.example/x')).toContain('>Open in SampCrew</a>');
    // A link in the middle of a sentence stays a plain link.
    expect(systemEmailContent('See https://a.example/x for more')).not.toContain('display:inline-block');
  });

  it('lays out heading, escaped message, button and footer', () => {
    const html = systemEmailHtml({ subject: 'Leave approved', text, company: 'Acme & Co', recipientEmail: 'priya@acme.example', year: '2026' });
    expect(html).toContain('>Acme &amp; Co</td>');
    expect(html).toContain('>Leave approved</td>');
    expect(html).toContain('Your leave &lt;request&gt; for 2 days was approved.');
    expect(html).toContain('>Open in SampCrew</a>');
    expect(html).toContain('SampCrew by SAMPLEDGE. You received this because you have an account.<br>&copy; 2026 Acme &amp; Co. This email was sent to priya@acme.example.');
    expect(html).not.toContain('\n--\n');
  });

  it('leaves emails people wrote and finished designs alone', () => {
    expect(isSystemEmail({ template: 'leave.approved' })).toBe(true);
    expect(isSystemEmail({ template: 'leave.approved', html_body: '<p>x</p>' })).toBe(false);
    expect(isSystemEmail({ template: 'comm.new', comm_account_id: 'a' })).toBe(false);
    expect(isSystemEmail({ template: 'communication.broadcast' })).toBe(false);
    expect(isSystemEmail({ template: 'email_template.test' })).toBe(false);
  });
});

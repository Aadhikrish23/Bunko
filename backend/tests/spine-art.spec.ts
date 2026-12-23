import { test, expect } from '@playwright/test';
import axios from 'axios';
import { generateSpineArt } from '../src/modules/images/spine-art-client';

// The image service withdrew the model Bunko used and blanks every picture from its replacement, so
// spine art is off unless a model is named.
test('no picture is asked for when no image model is set', async () => {
  const real = axios.post;
  let asked = 0;
  axios.post = (async () => {
    asked += 1;
    return { data: {} };
  }) as typeof axios.post;
  try {
    expect(await generateSpineArt('Dune', ['Frank Herbert'], 'en')).toBeNull();
    expect(asked).toBe(0);
  } finally {
    axios.post = real;
  }
});

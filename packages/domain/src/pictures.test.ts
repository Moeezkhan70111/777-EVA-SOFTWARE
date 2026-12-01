import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pictureShowsColour } from "./pictures.js";

describe("pictureShowsColour", () => {
  it("finds a colour written as whole words in the name, in any case", () => {
    assert.equal(pictureShowsColour("HUGO BLACK SIDE", "BLACK"), true);
    assert.equal(pictureShowsColour("hugo  black", "Black"), true);
    assert.equal(pictureShowsColour("HUGO-BLACK", "BLACK"), true);
    assert.equal(pictureShowsColour("HUGO BLACK BLUE", "BLACK BLUE"), true);
  });

  it("does not find part of a word, a colour that is not there, or an empty colour", () => {
    assert.equal(pictureShowsColour("HUGO BLUEBELL", "BLUE"), false);
    assert.equal(pictureShowsColour("HUGO BLUE BLACK", "BLACK BLUE"), false);
    assert.equal(pictureShowsColour("HUGO FRONT", "BLACK"), false);
    assert.equal(pictureShowsColour("HUGO", "  "), false);
  });
});

<?php

namespace SilverStripe\AssetAdmin\Tests\Api\DeleteQuestionTest;

use SilverStripe\Assets\File;
use SilverStripe\Dev\TestOnly;
use SilverStripe\ORM\DataObject;

/**
 * @property string $Title
 * @property int $FirstID
 * @property int $SecondID
 * @method File First()
 * @method File Second()
 */
class TwoFileHolder extends DataObject implements TestOnly
{
    private static string $table_name = 'DeleteQuestionTwoFileHolder';

    private static array $db = [
        'Title' => 'Varchar',
    ];

    private static array $has_one = [
        'First' => File::class,
        'Second' => File::class,
    ];
}
